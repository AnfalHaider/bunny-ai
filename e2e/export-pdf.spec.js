// F4: the page a chat is printed from, built by the real renderer in a browser: script text in a message never becomes an element, and no picture from the web is put in.
import { test, expect } from '@playwright/test';

const CONTENT = 'Look ![a red door](https://example.invalid/door.png) <img src=https://example.invalid/x.png> <script>alert(1)</script> </body></html><script>alert(2)</script>\n\n| a |\n|---|\n| ![t](https://example.invalid/t.png) |\n\n```js\n</script><script>alert(3)\n```';

test('F4: a message holding script and picture text yields no script, picture or button, and no request leaves the computer', async ({ page }) => {
  const outside = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') outside.push(r.url()); });
  await page.goto('/');
  const got = await page.evaluate(async (content) => {
    const { exportPdf } = await import('/src/ui/export-pdf.js');
    let html = '';
    const res = await exportPdf('x', {
      get: async () => ({ ok: true, json: async () => ({ title: '<script>alert(0)</script>', messages: [{ role: 'user', content }] }) }),
      desktop: { savePdf: async (_name, built) =>{ html = built; return { ok: true }; } },
    });
    const built = new DOMParser().parseFromString(html, 'text/html');
    return { ok: res.ok, scripts: built.querySelectorAll('script').length, pictures: built.querySelectorAll('img').length, buttons: built.querySelectorAll('button').length, text: built.body.textContent };
  }, CONTENT);
  expect(got).toMatchObject({ ok: true, scripts: 0, pictures: 0, buttons: 0 });
  expect(got.text).toContain('a red door');
  expect(got.text).toContain('<script>alert(1)</script>');
  expect(outside).toEqual([]);
});

for (const width of [1280, 700]) {
  test(`F4: at ${width} px a saved PDF is named where it can be seen, and a cancelled one says nothing`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 });
    await request.put('/api/settings', { data: { firstRunDone: true } });
    const chat = await (await request.post('/api/sessions', { data: { title: 'Orchard', messages: [{ role: 'user', content: 'hello' }] } })).json();
    await page.addInitScript(() => {
      window.__answers = [{ ok: true, cancelled: true }, { ok: true, saved: true, name: 'Orchard.pdf' }];
      window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}), savePdf: async () => window.__answers.shift() };
    });
    await page.goto(`/src/ui/index.html?s=${chat.id}`);
    await expect(page.locator('#chat-title')).toHaveText('Orchard');
    for (const saved of [false, true]) {
      await page.locator('#export').evaluate((b) => b.click()); // the bar or the menu, by width; the same button
      await page.locator('.export-modal [data-format="pdf"]').click();
      await expect(page.locator('.export-modal')).toHaveCount(0);
      await expect(page.locator('.toast')).toHaveCount(saved ? 1 : 0);
    }
    await expect(page.locator('.toast')).toHaveText('Saved Orchard.pdf');
    await expect(page.locator('.toast')).toBeInViewport();
    await request.delete(`/api/sessions/${chat.id}`);
  });
}
