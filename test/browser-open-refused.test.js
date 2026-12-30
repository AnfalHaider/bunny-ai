// browser_open in the desktop panel: a refused or failed open answers at once with the reason. The page's DOM and the views are stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const element = () => ({
  hidden: false, value: '', textContent: '', title: '', name: '', className: '', dataset: {}, style: {}, children: [],
  classList: { toggle() {}, contains: () => false },
  get firstChild() { return this.children[0]; },
  append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; }, remove() {},
  setAttribute() {}, addEventListener() {}, removeEventListener() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }),
});

/** A panel whose views answer `open` and `navigate` with `answers(msg)`; a loaded page then says it stopped loading, or `event(msg)` is told. */
async function panel(t, { answers = () => ({ ok: true }), event = (msg) => ({ event: 'loading', loading: false, tab: msg.tab }), api = () => ({}), desktop = true } = {}) {
  const byId = new Map([['browser-unreachable', element()]]);
  byId.get('browser-unreachable').append(element()); // the notice and its line of text
  const acts = []; const sent = [];
  let tell = () => {};
  const globals = {
    document: { getElementById: (id) => { if (!byId.has(id)) byId.set(id, element()); return byId.get(id); }, createElement: element, addEventListener() {}, querySelectorAll: () => [], body: element() },
    window: { addEventListener() {}, bunnyDesktop: !desktop ? undefined : {
      browserView: { send: async (msg) => { sent.push(msg); const out = answers(msg) ?? { ok: true }; if (msg.op === 'navigate' && out.ok) setImmediate(() => tell(event(msg))); return out; }, onEvent: (fn) => { tell = fn; } },
      browserAct: async (tab, action) => { acts.push(action); return { page: { url: sent.findLast((m) => m.op === 'navigate')?.url, title: 'T', text: 'read' } }; },
    } },
    location: { origin: 'http://127.0.0.1:7700' }, requestAnimationFrame: () => {},
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
    fetch: async (url, init) => {
      if (/down\.example/.test(url)) throw new Error('refused');
      if (!String(url).startsWith('/api/')) return {};
      const [status, body] = api(String(url), init?.body ? JSON.parse(init.body) : null);
      return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: new Map() };
    },
  };
  const before = Object.fromEntries(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  t.after(() => { for (const [k, d] of Object.entries(before)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; });
  const { initBrowserPane } = await import('../src/ui/browser-pane.js');
  return { pane: initBrowserPane({ getFolder: () => '', getChatId: () => 'chat-1', runInTerminal: async () => {} }), acts, sent, byId, tell: (e) => tell(e) };
}
const open = async (pane, url) => { const began = Date.now(); const out = await pane.act('open', { url }); return { out, ms: Date.now() - began }; };
const own = (msg) => (msg.url?.startsWith('http://127.0.0.1:7700') ? { ok: false, reason: 'own' } : { ok: true });

test('Bunny\'s own address is refused at once, nothing is read, and the panel keeps the page it had', async (t) => {
  const p = await panel(t, { answers: own });
  await open(p.pane, 'https://site.example/a');
  for (let i = 0; i < 2; i += 1) { // the second time answers as the first
    const { out, ms } = await open(p.pane, 'http://127.0.0.1:7700/api/artifacts/x/raw');
    assert.match(out.error, /Bunny AI itself.*Nothing was opened/);
    assert.ok(ms < 2000, `${ms} ms`);
  }
  assert.deepEqual(p.acts, ['read']);
  assert.equal(p.pane.currentUrl(), 'https://site.example/a');
});

test('a tab the panel cannot make is said at once', async (t) => {
  const p = await panel(t, { answers: (msg) => (msg.op === 'open' ? { ok: false, error: 'Too many tabs are open.' } : msg.op === 'navigate' ? { ok: false, error: 'The browser tab is not open.' } : { ok: true }) });
  const { out, ms } = await open(p.pane, 'https://site.example/');
  assert.match(out.error, /Too many tabs are open/);
  assert.ok(ms < 2000);
  assert.deepEqual(p.acts, []);
});

test('a page that fails to load answers with the reason, without waiting for the load', async (t) => {
  const p = await panel(t, { event: (msg) => ({ event: 'failed', tab: msg.tab, url: msg.url, description: 'ERR_CERT_DATE_INVALID' }) });
  const { out, ms } = await open(p.pane, 'https://site.example/');
  assert.match(out.error, /Could not load https:\/\/site\.example\/.*ERR_CERT_DATE_INVALID/);
  assert.ok(ms < 2000, `${ms} ms`);
  assert.deepEqual(p.acts, []);
});

test('nothing answering keeps its own words, and an address opened again is loaded again', async (t) => {
  const p = await panel(t);
  assert.match((await open(p.pane, 'https://down.example/')).out.error, /nothing is answering there/);
  await open(p.pane, 'https://site.example/a');
  const { out, ms } = await open(p.pane, 'https://site.example/a');
  assert.equal(out.page.text, 'read');
  assert.ok(ms < 2000, `${ms} ms`);
  assert.equal(p.sent.filter((m) => m.op === 'navigate' && m.url === 'https://site.example/a').length, 2);
});

const ID = '11111111-2222-3333-4444-555555555555';
const PAGE = `bunny-artifact://${ID}/`;
const RAW = `http://127.0.0.1:7700/api/artifacts/${ID}/raw`;
const settle = () => new Promise((r) => setTimeout(r, 30));

test('an artifact address from the app opens at once and is read, and the bar shows its name', async (t) => {
  const p = await panel(t);
  const { out, ms } = await open(p.pane, PAGE);
  assert.equal(out.page.text, 'read');
  assert.ok(ms < 2000, `${ms} ms`);
  assert.equal(p.sent.findLast((m) => m.op === 'navigate').url, PAGE);
  p.tell({ event: 'title', tab: p.sent.findLast((m) => m.op === 'navigate').tab, title: 'Sum' });
  assert.equal(p.byId.get('browser-url').value, 'Artifact: Sum');
});

test('without the desktop app an artifact is not opened in the panel', async (t) => {
  const p = await panel(t, { desktop: false });
  assert.match((await open(p.pane, PAGE)).out.error, /desktop app/);
});

test('the person\'s paste of an artifact address asks the app, then opens it', async (t) => {
  const asked = [];
  const p = await panel(t, { answers: own, api: (url, body) => { asked.push([url, body]); return url.includes(ID) ? [200, { url: PAGE, title: 'Sum' }] : [404, { message: 'No such artifact' }]; } });
  p.pane.navigate(RAW);
  await settle();
  assert.deepEqual(asked, [[`/api/artifacts/${ID}/panel`, { sessionId: 'chat-1' }]]);
  assert.equal(p.sent.findLast((m) => m.op === 'navigate').url, PAGE);
  assert.equal(p.byId.get('browser-url').value, 'Artifact: Sum');
  p.pane.navigate(RAW.replace(ID, ID.replace('1', '9')));
  await settle();
  assert.equal(p.sent.filter((m) => m.op === 'navigate').length, 1);
  assert.match(p.byId.get('browser-unreachable').children[0].textContent, /No such artifact/);
});
