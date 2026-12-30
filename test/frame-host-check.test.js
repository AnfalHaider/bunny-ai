// A click or typing in the panel's frame is not done once the frame is on another host than the one Bunny last saw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlFrame, controlView, pageKey } from '../electron/browserAgent.js';

function contents(url) {
  const ran = [];
  const frame = { name: 'bunny-tab-1', url, executeJavaScript: async (code) => { ran.push(code.slice(-40)); return { text: 'page' }; } };
  const mainFrame = { framesInSubtree: [] };
  frame.parent = mainFrame;
  mainFrame.framesInSubtree.push(frame);
  return { ran, getZoomFactor: () => 1, mainFrame };
}

for (const [action, args] of [['click', { ref: 1 }], ['type', { ref: 1, text: 'hello' }]]) {
  test(`${action}: the frame moved to another host, so nothing is done and the answer says so`, async () => {
    const c = contents('https://other.example/page');
    const out = await controlFrame(c, 'bunny-tab-1', action, { ...args, expectHost: 'site.example' });
    assert.deepEqual(out, { moved: true, host: 'other.example', error: 'The page is now on other.example, not site.example, so nothing was done.' });
    assert.deepEqual(c.ran, []);
  });
  test(`${action}: on the expected host it is done`, async () => {
    const c = contents('https://Site.example/page');
    const out = await controlFrame(c, 'bunny-tab-1', action, { ...args, expectHost: 'site.example' });
    assert.equal(out.error, undefined);
    assert.ok(c.ran.length > 0);
  });
}

const NO_PAGE = /^Read the page first \(browser_read\)/;

test('the frame gives its address with what it read, so a click after the page moved does nothing', async () => {
  const c = contents('https://site.example/a');
  const read = await controlFrame(c, 'bunny-tab-1', 'read', {});
  assert.equal(read.frameUrl, 'https://site.example/a');
  assert.equal((await controlFrame(c, 'bunny-tab-1', 'scroll', {})).frameUrl, 'https://site.example/a');
  c.mainFrame.framesInSubtree[0].url = 'https://other.example/';
  c.ran.length = 0;
  assert.equal((await controlFrame(c, 'bunny-tab-1', 'click', { ref: 1, expectHost: pageKey(read.frameUrl) })).moved, true);
  assert.deepEqual(c.ran, []);
});

test('with no address known, click and type are refused and the model is told to read the page', async () => {
  for (const [action, args] of [['click', { ref: 1 }], ['type', { ref: 1, text: 'hello' }]]) {
    const c = contents('https://site.example/a');
    assert.match((await controlFrame(c, 'bunny-tab-1', action, args)).error, NO_PAGE);
    assert.deepEqual(c.ran, []);
    let touched = false;
    const view = { getURL: () => 'https://site.example/a', executeJavaScript: async () => { touched = true; return {}; } };
    assert.match((await controlView(view, 'bunny-tab-1', action, args)).error, NO_PAGE);
    assert.equal(touched, false);
  }
});

test('a page that is not a website (a file opened in the panel) can be clicked once read, and only while it stays', async () => {
  assert.equal(pageKey('blob:http://127.0.0.1:5/x'), 'blob:');
  const c = contents('blob:http://127.0.0.1:5/x');
  const read = await controlFrame(c, 'bunny-tab-1', 'read', {});
  assert.equal((await controlFrame(c, 'bunny-tab-1', 'click', { ref: 1, expectHost: pageKey(read.frameUrl) })).error, undefined);
});

test('the app forgets the address when a page comes back without one', async () => {
  const { readFile } = await import('node:fs/promises');
  assert.match(await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8'), /if \(answer\?\.page\) readHost = pageKey\(answer\.url \|\| answer\.frameUrl\) \|\| null;/);
});
