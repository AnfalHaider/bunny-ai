import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// QUICKASK-NO-PCSEARCH (0.1.19): Search this PC is for chats. The Quick ask bar has no + menu entry for it, no list of found files and no search of its own: a question that asks to find a file
// is not sent, and the card offers a Bunny chat (Ask in Bunny) where the search runs under the usual cards. The bar's own page runs here with a stand-in for its preload (window.quickAsk).
// (Chromium will not load a module script from file://; Electron does. The repository's electron/quick-ask and src/ui folders are served on loopback for this run, files unchanged.)
const ROOT = fileURLToPath(new URL('../', import.meta.url));
let server;
let BAR = '';
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '');
    if (!/^(electron\/quick-ask|src\/ui)\/[\w./-]+$/.test(path) || path.includes('..')) { res.writeHead(404).end(); return; }
    try { const body = await readFile(join(ROOT, path)); res.writeHead(200, { 'content-type': path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' }); res.end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BAR = `http://127.0.0.1:${server.address().port}/electron/quick-ask/bar.html`;
});
test.afterAll(() => new Promise((r) => server.close(r)));

async function openBar(page) {
  await page.addInitScript(() => {
    window.__calls = [];
    let listener = () => {};
    const note = (name) => (...args) => { window.__calls.push([name, ...args]); return Promise.resolve({ ok: true }); };
    window.quickAsk = new Proxy({
      init: () => Promise.resolve({ theme: 'system', font: 'system', motion: '', model: 'Auto' }),
      onAnswer: (fn) => { listener = fn; return () => {}; },
      onEscape: () => () => {},
      ask: note('ask'), submit: note('submit'), openInBunny: note('openInBunny'), stop: note('stop'),
    }, { get: (target, key) => (key in target ? target[key] : note(String(key))) });
    window.__emit = (event) => listener(event);
  });
  await page.setViewportSize({ width: 760, height: 700 });
  await page.goto(BAR);
  await expect(page.locator('#text')).toBeVisible();
}
const calls = (page) => page.evaluate(() => window.__calls);

for (const scheme of ['light', 'dark']) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });

    test('the + menu has the screenshot and the file, and no Search this PC; the model line names only the web', async ({ page }) => {
      await openBar(page);
      await page.locator('#text').fill('tax');
      await page.locator('#plus').click();
      await expect(page.locator('#shot-item')).toBeVisible();
      await expect(page.locator('#file-item')).toBeVisible();
      await expect(page.locator('#pc-item')).toHaveCount(0);
      await expect(page.locator('#pc-list')).toHaveCount(0);
      await expect(page.locator('#modelline')).toHaveText('Answers with Auto · web search');
    });

    test('a question that asks to find a file is not sent: the card says files are searched in a Bunny chat, and Ask in Bunny opens that chat with the question', async ({ page }) => {
      await openBar(page);
      await page.locator('#text').fill('find my tax return file');
      await page.keyboard.press('Enter');
      await expect(page.locator('#card')).toContainText('Files on this PC are searched in a Bunny chat');
      await expect(page.locator('#card')).toContainText('Quick ask does not look at your files.');
      await expect(page.locator('#card')).toContainText('Nothing was searched.');
      await expect(page.locator('#card button', { hasText: 'Ask in Bunny' })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `test-results/quickask-files-card-${scheme}.png` });
      await page.locator('#card button', { hasText: 'Ask in Bunny' }).click();
      const all = await calls(page);
      expect(all.some((c) => c[0] === 'ask')).toBe(false);
      expect(all.find((c) => c[0] === 'submit')).toEqual(['submit', 'find my tax return file', []]);
    });

    test('Bunny\'s own sentence for a files question the model refused shows the same card, with no model line', async ({ page }) => {
      await openBar(page);
      await page.locator('#text').fill('where is my tax return');
      await page.keyboard.press('Enter');
      await page.evaluate(() => {
        window.__emit({ type: 'restart' });
        window.__emit({ type: 'delta', text: 'Quick ask does not look at your files. Ask it in a Bunny chat, where Search this PC can look for them. Nothing was searched.' });
        window.__emit({ type: 'done', model: 'Auto', finished: true, lookups: 0, sources: [], own: 'pc-chat' });
      });
      await expect(page.locator('#card')).toContainText('Files on this PC are searched in a Bunny chat');
      await expect(page.locator('#meta')).toBeHidden();
      await expect(page.locator('#card button', { hasText: 'Ask in Bunny' })).toBeVisible();
    });
  });
}
