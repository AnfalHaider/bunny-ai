// Artifacts in the panel: the panel's own scheme, its headers, and who may send a tab there. Electron is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createBrowserViews, requestAllowed, loadable } from '../electron/browserViews.js';
import { pageKey } from '../electron/browserAgent.js';

const OWN_PORT = '45678';
const ID = '11111111-2222-3333-4444-555555555555';
const PAGE = `bunny-artifact://${ID}/`;

function fakeContents() {
  const c = new EventEmitter();
  c.loaded = [];
  c.scripts = [];
  c.isolated = [];
  c.closed = false;
  c.opener = null;
  c.setWindowOpenHandler = (fn) => { c.opener = fn; };
  c.loadURL = async (url) => { c.loaded.push(url); };
  c.getTitle = () => 'A title';
  c.reload = () => { c.reloaded = true; };
  c.stop = () => { c.stopped = true; };
  c.close = () => { c.closed = true; };
  c.goBack = () => { c.wentBack = true; };
  c.canGoBack = () => true;
  c.canGoForward = () => false;
  c.executeJavaScript = async (code) => { c.scripts.push(code); return c.answer ?? { url: 'https://x/', title: 't', text: 'hello', elements: [] }; };
  c.executeJavaScriptInIsolatedWorld = async (world, parts) => { c.isolated.push([world, parts[0].code]); return c.answer ?? { url: 'https://x/', title: 't', text: 'hello', elements: [] }; };
  c.capturePage = async () => ({ getSize: () => ({ width: 800, height: 600 }), resize: () => ({ toDataURL: () => 'data:image/png;base64,small' }), toDataURL: () => 'data:image/png;base64,AAAA' });
  return c;
}

function setup() {
  const made = [];
  const added = [];
  const removed = [];
  class FakeView {
    constructor(options) { this.options = options; this.webContents = fakeContents(); this.bounds = null; this.visible = true; made.push(this); }
    setBounds(b) { this.bounds = b; }
    setVisible(v) { this.visible = v; }
  }
  const sessions = new Map();
  const session = {
    fromPartition: (name) => {
      if (!sessions.has(name)) {
        const ses = new EventEmitter();
        Object.assign(ses, {
          name, requestHandler: null, checkHandler: null, beforeRequest: null,
          setPermissionRequestHandler(fn) { this.requestHandler = fn; }, setPermissionCheckHandler(fn) { this.checkHandler = fn; },
          webRequest: { onBeforeRequest: (fn) => { ses.beforeRequest = fn; } },
          setCalls: [], cleared: 0, cacheCleared: 0,
          cookies: Object.assign(new EventEmitter(), { set: async (d) => { ses.setCalls.push(d); } }),
          async clearStorageData() { this.cleared += 1; }, async clearCache() { this.cacheCleared += 1; },
        });
        ses.handlers = new Map(); ses.protocol = { handle: (scheme, fn) => ses.handlers.set(scheme, fn) };
        sessions.set(name, ses);
      }
      return sessions.get(name);
    },
  };
  const win = { contentView: { addChildView: (v) => added.push(v), removeChildView: (v) => removed.push(v) }, getContentBounds: () => ({ x: 0, y: 0, width: 1000, height: 700 }) };
  const views = createBrowserViews({ WebContentsView: FakeView, session, getWindow: () => win, getOwnPort: () => OWN_PORT, artifactPage: async (id) => (id === ID ? '<h1>Hello</h1>' : null) });
  const page = Object.assign(new EventEmitter(), { sent: [], send(channel, payload) { this.sent.push([channel, payload]); }, getZoomFactor: () => 1, isDestroyed: () => false });
  return { views, made, added, removed, page, session, win };
}

const ask = (ses, details) => new Promise((resolve) => ses.beforeRequest(details, resolve));


function opened() {
  const s = setup();
  s.views.handle(s.page, { op: 'open', tab: 'bunny-tab-1' });
  const ses = s.session.fromPartition('persist:bunny-browser');
  return { ...s, ses, contents: s.made[0].webContents, serve: ses.handlers.get('bunny-artifact') };
}

test('the scheme answers one artifact by its exact id, GET only, with a locked-down header', async () => {
  const { serve } = opened();
  const res = await serve(new Request(PAGE));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<h1>Hello</h1>');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('content-security-policy'), "sandbox allow-scripts allow-forms; connect-src 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; worker-src 'none'");
  for (const url of [`${PAGE}x`, `${PAGE}?a=1`, `bunny-artifact://${ID.replace('1', '9')}/`, 'bunny-artifact://abc/', `bunny-artifact://${ID}:80/`]) {
    const no = await serve(new Request(url));
    assert.deepEqual([no.status, await no.text()], [404, ''], url);
  }
  const post = await serve(new Request(PAGE, { method: 'POST', body: 'x' }));
  assert.equal(post.status, 404);
});

test('only Bunny\'s own window sends a tab there; the address is then allowed for that tab\'s page alone', async () => {
  const { views, page, ses, contents } = opened();
  contents.id = 7;
  const page7 = { url: PAGE, resourceType: 'mainFrame', webContentsId: 7 };
  assert.equal((await ask(ses, page7)).cancel, true, 'not sent there yet');
  assert.deepEqual(views.handle(page, { op: 'navigate', tab: 'bunny-tab-1', url: PAGE }), { ok: true });
  assert.deepEqual(contents.loaded, [PAGE]);
  assert.equal((await ask(ses, page7)).cancel, false);
  for (const other of [{ ...page7, resourceType: 'subFrame' }, { ...page7, resourceType: 'image' }, { ...page7, resourceType: 'xhr' }, { ...page7, webContentsId: 8 }, { ...page7, url: `bunny-artifact://${ID.replace('1', '9')}/` }]) {
    assert.equal((await ask(ses, other)).cancel, true, JSON.stringify(other));
  }
  const second = views.handle(page, { op: 'open', tab: 'bunny-tab-2', url: PAGE });
  assert.deepEqual(second, { ok: true }, 'a new tab of Bunny\'s window may start there');
});

test('a web page cannot go there: link, redirect, frame, new window, form', async () => {
  const { page, contents } = opened();
  for (const event of ['will-navigate', 'will-redirect', 'will-frame-navigate']) {
    let stopped = false;
    contents.emit(event, { preventDefault: () => { stopped = true; }, isMainFrame: event !== 'will-frame-navigate' }, PAGE);
    assert.equal(stopped, true, event);
  }
  assert.deepEqual(contents.opener({ url: PAGE }), { action: 'deny' });
  assert.equal(page.sent.length, 0, 'no new tab is asked for');
  assert.equal(loadable(PAGE, OWN_PORT), false);
  assert.equal(requestAllowed({ url: PAGE, resourceType: 'mainFrame' }, OWN_PORT), false);
});

test('Bunny\'s own port is refused as before, and other schemes too', () => {
  const { views, page } = opened();
  for (const url of [`http://127.0.0.1:${OWN_PORT}/api/artifacts/${ID}/raw`, 'bunny-artifact://not-an-id/', `${PAGE}raw`, 'file:///C:/x', 'bunny-pdf://x/']) {
    assert.equal(views.handle(page, { op: 'navigate', tab: 'bunny-tab-1', url }).ok, false, url);
  }
});

test('the page\'s site is the artifact itself', () => {
  assert.equal(pageKey(PAGE), `bunny-artifact:${ID}`);
  assert.equal(pageKey('https://example.com/a'), 'example.com');
});

test('a page of an artifact cannot take the panel anywhere: link, script, meta refresh, form, redirect', async () => {
  const { views, page, contents } = opened();
  let cleared = 0;
  contents.navigationHistory = { clear: () => { cleared += 1; }, canGoBack: () => false, canGoForward: () => false };
  views.handle(page, { op: 'navigate', tab: 'bunny-tab-1', url: PAGE });
  contents.emit('did-navigate', {}, PAGE, 200);
  assert.equal(cleared, 1, 'no earlier page to go back to from the artifact');
  const stopped = (event, url, isMainFrame = true) => { let no = false; contents.emit(event, { preventDefault: () => { no = true; }, isMainFrame }, url); return no; };
  for (const event of ['will-navigate', 'will-redirect', 'will-frame-navigate']) {
    for (const url of ['https://away.invalid/?typed=secret', 'http://away.invalid/', PAGE]) assert.equal(stopped(event, url), true, `${event} ${url}`);
  }
  assert.ok(page.sent.some(([, e]) => e.event === 'navigation-blocked' && e.url.startsWith('https://away.invalid/')), 'the panel is told');
  assert.ok(!page.sent.some(([, e]) => e.event === 'new-tab'), 'nothing is opened for it');
  views.handle(page, { op: 'navigate', tab: 'bunny-tab-1', url: 'https://site.invalid/' });
  assert.equal(stopped('will-navigate', 'https://other.invalid/'), false, 'a web page navigates as before');
});
