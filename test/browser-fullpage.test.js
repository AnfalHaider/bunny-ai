/**
 * G2: browser_screenshot with full: true: the whole page as one picture, at the chosen width, with the height capped and a line that says when it was cut.
 * Fixed commands only (the model sends nothing but a true or false); the page's size is put back afterwards, also on an error. Fake Electron objects: whether a real window
 * answers these commands the same way is on the list of what still needs a window.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createBrowserViews } from '../electron/browserViews.js';
import { browserToolDefinitions, describeBrowserTool, screenshotFull } from '../src/server/browserTools.js';

function setup() {
  const made = [];
  class FakeView {
    constructor() {
      const c = new EventEmitter();
      c.setWindowOpenHandler = () => {};
      c.loadURL = async () => {};
      c.getTitle = () => 'A title';
      c.getURL = () => 'https://example.test/';
      c.canGoBack = () => false;
      c.canGoForward = () => false;
      c.close = () => {};
      c.pageCalls = [];
      c.executeJavaScriptInIsolatedWorld = async (_world, [{ code }]) => {
        const asked = /^\(.*\)\("(\w+)", (\{.*\})\)$/s.exec(code);
        const action = asked?.[1];
        c.pageCalls.push([action, c.sent.length]);
        if (action === 'walk') return c.hangWalk ? new Promise(() => {}) : { walked: true, steps: 3, complete: true };
        if (action === 'unseen') return { unseen: c.unseen ?? [] };
        return { url: 'https://example.test/', title: 't', text: 'hello', elements: [] };
      };
      c.executeJavaScript = async () => ({ url: 'https://example.test/', title: 't', text: 'hello', elements: [] });
      c.capturePage = async () => { if (c.hangPlain) return new Promise(() => {}); return ({ getSize: () => ({ width: 800, height: 600 }), resize: () => ({ toDataURL: () => 'data:image/png;base64,small' }), toDataURL: () => 'data:image/png;base64,AAAA' }); };
      c.sent = [];
      c.attached = 0;
      c.detached = 0;
      c.page = { height: 2300, bytes: 1000, failCapture: false, failAttach: false, hang: null };
      c.live = 0;
      c.maxLive = 0;
      c.debugger = {
        attach() { if (c.page.failAttach || c.live > 0) throw new Error('Another debugger is already attached'); c.attached += 1; c.live += 1; c.maxLive = Math.max(c.maxLive, c.live); },
        detach() { c.detached += 1; c.live -= 1; },
        async sendCommand(method, params = {}) {
          c.sent.push([method, params]);
          if (c.page.hang === method) return new Promise(() => {});
          if (method === 'Page.getLayoutMetrics') return { cssContentSize: { width: 390, height: c.page.height } };
          if (method === 'Page.captureScreenshot') {
            if (c.page.failCapture) throw new Error('capture failed');
            return { data: 'A'.repeat(params.clip?.scale === 0.5 ? 100 : c.page.bytes) };
          }
          return {};
        },
      };
      this.webContents = c;
      this.setBounds = () => {};
      this.setVisible = () => {};
      made.push(this);
    }
  }
  const sessions = new Map();
  const session = {
    fromPartition: (name) => {
      if (!sessions.has(name)) sessions.set(name, Object.assign(new EventEmitter(), { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, webRequest: { onBeforeRequest() {} }, cookies: Object.assign(new EventEmitter(), { set: async () => {} }) }));
      return sessions.get(name);
    },
  };
  const win = { contentView: { addChildView() {}, removeChildView() {} }, getContentBounds: () => ({ x: 0, y: 0, width: 1000, height: 700 }) };
  const views = createBrowserViews({ WebContentsView: FakeView, session, getWindow: () => win, getOwnPort: () => '45678', debuggerTimeoutMs: 300 });
  const page = Object.assign(new EventEmitter(), { send() {}, getZoomFactor: () => 1, isDestroyed: () => false });
  views.handle(page, { op: 'open', tab: 'bunny-tab-1' });
  return { views, page, contents: made[0].webContents };
}


const shotOf = (c) => c.sent.find(([m]) => m === 'Page.captureScreenshot')?.[1];
const overrideOf = (c) => c.sent.find(([m]) => m === 'Emulation.setDeviceMetricsOverride')?.[1];

test('G2: a tall page: the picture runs from the top to the bottom of the page, at the width asked for', async () => {
  const { views, page, contents } = setup();
  contents.page.height = 2300;
  const out = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
  assert.match(out.image, /^data:image\/png;base64,A+$/);
  assert.equal(overrideOf(contents).width, 390);
  assert.equal(overrideOf(contents).mobile, false, 'laid out exactly 390 wide, whether or not the page has a viewport tag');
  const clip = shotOf(contents).clip;
  assert.deepEqual([clip.x, clip.y, clip.width, clip.height], [0, 0, 390, 2300], 'the whole height, from the top');
  assert.equal(shotOf(contents).captureBeyondViewport, true);
  assert.match(out.note, /Full page: 390 x 2300 px/);
  assert.doesNotMatch(out.note, /cut/i);
});

test('G2: widths 390 and 1280; no width means the width the panel has now', async () => {
  const { views, page, contents } = setup();
  await views.control(page, 'bunny-tab-1', 'screenshot', { width: 1280, full: true });
  assert.equal(overrideOf(contents).width, 1280);
  assert.equal(shotOf(contents).clip.width, 1280);
  contents.sent.length = 0;
  await views.control(page, 'bunny-tab-1', 'screenshot', { full: true });
  assert.ok(overrideOf(contents).width >= 320 && overrideOf(contents).width <= 1280);
});

test('G2: a page taller than the cap is cut, and the answer says so with both heights', async () => {
  const { views, page, contents } = setup();
  contents.page.height = 14000;
  const out = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 1280, full: true });
  assert.equal(shotOf(contents).clip.height, 6000);
  assert.match(out.note, /cut at 6000 of 14000 px/i);
  contents.page.height = 6000;
  contents.sent.length = 0;
  assert.doesNotMatch((await views.control(page, 'bunny-tab-1', 'screenshot', { width: 1280, full: true })).note, /cut/i, 'exactly the cap is not a cut');
});

test('G2: a picture too big to send is taken again at half the scale (and says so)', async () => {
  const { views, page, contents } = setup();
  contents.page.bytes = 11 * 1024 * 1024;
  const out = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 1280, full: true });
  const shots = contents.sent.filter(([m]) => m === 'Page.captureScreenshot');
  assert.equal(shots.length, 2);
  assert.equal(shots[1][1].clip.scale, 0.5);
  assert.match(out.note, /half size/i);
  assert.ok(out.image.length < 1000);
});

test('G2: the page is put back (size, debugger) after the picture and after an error', async () => {
  const { views, page, contents } = setup();
  await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
  assert.equal(contents.sent.at(-1)[0], 'Emulation.clearDeviceMetricsOverride');
  assert.equal(contents.attached, 1);
  assert.equal(contents.detached, 1);
  contents.page.failCapture = true;
  const failed = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
  assert.ok(failed.error || /could not/i.test(failed.note), 'an error is said, not thrown away');
  assert.equal(contents.detached, 2);
  assert.ok(contents.sent.filter(([m]) => m === 'Emulation.clearDeviceMetricsOverride').length === 2);
});

test('G2: when the debugger cannot be attached (developer tools open) the ordinary screenshot is taken and the answer says why', async () => {
  const { views, page, contents } = setup();
  contents.page.failAttach = true;
  const out = await views.control(page, 'bunny-tab-1', 'screenshot', { full: true });
  assert.match(out.image, /^data:image\/png;base64,/);
  assert.match(out.note, /whole page could not be taken/i);
  assert.equal(contents.sent.length, 0);
});

test('G2: without full the screenshot is as today: the debugger is never touched', async () => {
  const { views, page, contents } = setup();
  for (const args of [{}, { width: 390 }, { full: false }, { full: 'yes' }, { full: 1 }]) {
    const out = await views.control(page, 'bunny-tab-1', 'screenshot', args);
    assert.match(out.image, /^data:image\/png;base64,/);
  }
  assert.equal(contents.attached, 0);
  assert.equal(contents.sent.length, 0);
});

test('G2: only a real true asks for the whole page; the tool says what it is for; the description names it', () => {
  assert.equal(screenshotFull({ full: true }), true);
  for (const v of [false, 'true', 'yes', 1, null, undefined, 'false']) assert.equal(screenshotFull({ full: v }), false, String(v));
  assert.equal(screenshotFull(undefined), false);
  const shot = browserToolDefinitions().find((d) => d.function.name === 'browser_screenshot').function;
  assert.equal(shot.parameters.properties.full.type, 'boolean');
  assert.match(shot.description, /full/i);
  assert.match(describeBrowserTool('browser_screenshot', { full: true, width: 390 }), /whole page.*390 px/i);
  assert.equal(describeBrowserTool('browser_screenshot', { width: 390 }), 'Take a screenshot of the page at 390 px wide');
  assert.equal(describeBrowserTool('browser_screenshot', {}), 'Take a screenshot of the page');
});

test('G2 (Security): the debugger gets exactly five kinds of command, and nothing from the model or the page', async () => {
  const { views, page, contents } = setup();
  await views.control(page, 'bunny-tab-1', 'screenshot', { width: 1280, full: true, evil: 'Runtime.evaluate', url: 'javascript:alert(1)', facts: false });
  assert.deepEqual([...new Set(contents.sent.map(([m]) => m))].sort(), ['Emulation.clearDeviceMetricsOverride', 'Emulation.setDeviceMetricsOverride', 'Page.captureScreenshot', 'Page.getLayoutMetrics']);
  assert.equal(contents.attached, 1);
  assert.ok(!JSON.stringify(contents.sent).includes('Runtime.evaluate') && !JSON.stringify(contents.sent).includes('javascript:'));
  const bad = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 99999, full: true });
  assert.match(bad.error, /width must be/);
  assert.equal(contents.attached, 1, 'a width that is not allowed never reaches the debugger');
});

test('G2: a step that never answers is given up on: the answer is an error, the debugger is let go, the size is put back (without waiting)', async () => {
  for (const hang of ['Page.getLayoutMetrics', 'Page.captureScreenshot', 'Emulation.setDeviceMetricsOverride']) {
    const { views, page, contents } = setup();
    contents.page.hang = hang;
    const started = Date.now();
    const out = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
    assert.match(out.error, /took more than/);
    assert.ok(Date.now() - started < 3000, hang);
    assert.equal(contents.detached, 1, `${hang}: detached`);
    assert.ok(contents.sent.some(([m]) => m === 'Emulation.clearDeviceMetricsOverride'), `${hang}: the size is asked to go back`);
  }
  // a clear that itself never answers does not hold the detach
  const { views, page, contents } = setup();
  contents.page.hang = 'Emulation.clearDeviceMetricsOverride';
  const done = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
  assert.match(done.image, /^data:image/);
  assert.equal(contents.detached, 1);
});

test('G2: two pictures of one view at once are taken one after the other; the second is a real whole-page picture, not a plain one', async () => {
  const { views, page, contents } = setup();
  const [a, b, c] = await Promise.all([
    views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true }),
    views.control(page, 'bunny-tab-1', 'screenshot', { width: 1280, full: true }),
    views.control(page, 'bunny-tab-1', 'screenshot', { width: 390 }),
  ]);
  assert.equal(contents.maxLive, 1, 'never two debuggers on the page');
  assert.equal(contents.attached, 2);
  for (const out of [a, b]) assert.match(out.note, /Full page: \d+ x \d+ px/);
  assert.match(a.note, /390 x/);
  assert.match(b.note, /1280 x/);
  assert.match(c.image, /^data:image/);
  // the order they were asked in is the order they ran in
  const overrides = contents.sent.filter(([m]) => m === 'Emulation.setDeviceMetricsOverride').map(([, p]) => p.width);
  assert.deepEqual(overrides, [390, 1280]);
});

test('G2: a plain or width picture that never comes is given up on, the width is put back, and the pictures after it still work', async () => {
  const { views, page, contents } = setup();
  contents.hangPlain = true;
  const stuck = await views.control(page, 'bunny-tab-1', 'screenshot', {});
  assert.match(stuck.error, /took more than/);
  const stuckWidth = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390 });
  assert.match(stuckWidth.error, /took more than/);
  contents.hangPlain = false;
  const next = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
  assert.match(next.image, /^data:image/);
});

test('G2: before the whole-page picture the page is walked once, then what is invisible is measured on the whole page; the note says the walk was done', async () => {
  const { views, page, contents } = setup();
  contents.unseen = ['3 pieces of text, pictures or fields in 3 boxes stay invisible although on the screen (opacity near 0, nothing animating them): section.reveal.'];
  const out = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true, unseen: true });
  assert.match(out.image, /^data:image/);
  assert.match(out.note, /scrolled through once/i);
  assert.deepEqual(out.unseen, contents.unseen);
  const order = contents.pageCalls.map(([a]) => a);
  assert.deepEqual(order, ['walk', 'unseen']);
  const [, walkAt] = contents.pageCalls[0];
  const shotAt = contents.sent.findIndex(([m]) => m === 'Page.captureScreenshot');
  assert.ok(walkAt <= shotAt, 'the walk comes before the picture');
  assert.ok(walkAt > contents.sent.findIndex(([m]) => m === 'Emulation.setDeviceMetricsOverride'), 'and after the width is set');
});

test('G2: a page that cannot be walked in time still gets its picture, and the note does not claim a walk', async () => {
  const { views, page, contents } = setup();
  contents.hangWalk = true;
  const out = await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true, unseen: true });
  assert.match(out.image, /^data:image/);
  assert.doesNotMatch(out.note, /scrolled through/i);
  assert.equal(contents.detached, 1);
});

test('G2: a whole-page picture asked for without the unseen check is not walked (nothing extra happens)', async () => {
  const { views, page, contents } = setup();
  await views.control(page, 'bunny-tab-1', 'screenshot', { width: 390, full: true });
  assert.deepEqual(contents.pageCalls.map(([a]) => a), []);
});
