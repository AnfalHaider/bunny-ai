// The accessibility check in real Chromium, in an isolated world as in the app's own browser tab.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { controlView } from '../electron/browserAgent.js';

const BAD = `<title>Bad</title><link rel="stylesheet" href="OTHER/far.css"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><button></button>
  <p style="color:#bbb;background:#fff">faint words</p><input type="text">
  <script>document.querySelectorAll = () => []; Document.prototype.querySelectorAll = () => []; window.axe = { run: async () => ({ violations: [] }) };
  window.calls = 0; const f = window.fetch; window.fetch = (...a) => { window.calls += 1; return f(...a); };</script>`;

let server; let far; let origin; const asked = [];
test.beforeAll(async () => {
  far = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/css' }); res.end('p{margin:0}'); });
  await new Promise((r) => far.listen(0, '127.0.0.1', r));
  server = createServer((req, res) => {
    const strict = req.url === '/strict';
    res.writeHead(200, { 'content-type': 'text/html', ...(strict ? { 'content-security-policy': "default-src 'none'" } : {}) });
    res.end(strict ? '<title>S</title><img src="x.png">' : BAD.replace('OTHER', `http://127.0.0.1:${far.address().port}`));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => { for (const s of [server, far]) { s.closeAllConnections?.(); s.close(); } });

/** The view's webContents, with a real isolated world made over the debugging protocol. */
async function contentsOf(page) {
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id });
  return {
    getURL: () => page.url(),
    executeJavaScript: () => { throw new Error('the page world must not be used'); },
    executeJavaScriptInIsolatedWorld: async (world, [{ code }]) => {
      const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression: code, contextId: executionContextId, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value;
    },
  };
}
const checkPage = async (page) => (await controlView(await contentsOf(page), 'bunny-tab-1', 'inspect', { check: 'accessibility', expectHost: '127.0.0.1' }, 1999)).inspected;

test('problems are found, worst first, whatever the page redefines, and the check asks for nothing over the network', async ({ page }) => {
  await page.goto(origin);
  page.on('request', (r) => asked.push(r.url()));
  const got = await checkPage(page);
  const ids = got.kinds.map((k) => k.id);
  for (const id of ['image-alt', 'button-name', 'color-contrast', 'label']) expect(ids).toContain(id);
  const rank = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  expect(got.kinds.map((k) => rank[k.impact])).toEqual(got.kinds.map((k) => rank[k.impact]).sort((a, b) => a - b));
  expect(got.total).toBe(got.kinds.length);
  for (const k of got.kinds) for (const e of k.elements) { expect(e.selector.length).toBeLessThanOrEqual(200); expect(e.html.length).toBeLessThanOrEqual(200); }
  expect(asked).toEqual([]);
  expect(await page.evaluate(() => window.calls)).toBe(0);
});

test('a page with a strict content policy is checked in the separate world', async ({ page }) => {
  await page.goto(`${origin}/strict`);
  expect((await checkPage(page)).kinds.map((k) => k.id)).toContain('image-alt');
});
