// A page over a chat whose reply is running: going back never reloads or stops it, one Esc closes one thing, nothing opens out of sight.
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const call = (name, args) => frame({ tool_calls: [{ index: 0, id: `c_${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
let server; let port;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"scripted"}]}'); return; }
      const { messages } = JSON.parse(raw);
      const told = messages.some((m) => m.role === 'tool');
      const asks = /pick a colour/.test(String([...messages].reverse().find((m) => m.role === 'user')?.content ?? ''));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${told ? frame({ content: 'Painting it.' }) : !asks ? frame({ content: 'hello there' }) : call('ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.afterAll(async () => { await new Promise((r) => server.close(r)); });
test.afterEach(async ({ request }) => {
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: null } });
});

test('with a reply running and a question waiting, every way back from a page leaves both as they were', async ({ page, request }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await resetProfile(request);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: `http://127.0.0.1:${port}/v1` } });
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
  await page.locator('#input').fill('say hello'); // the chat has its row before the reply that matters starts
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('a.session-link[aria-current="page"]')).toBeVisible();
  await page.locator('#input').fill('pick a colour for the shop');
  await page.locator('#send').click();
  const card = page.locator('.question-card');
  await expect(card).toBeVisible();
  const row = page.locator('a.session-link[aria-current="page"]');
  await expect(row).toBeVisible();
  await page.evaluate(() => { window.__same = true; });

  const backdrop = page.locator('#settings-backdrop');
  const still = async () => {
    await expect(backdrop).toBeHidden();
    expect(await page.evaluate(() => window.__same), 'the page was not reloaded').toBe(true);
    await expect(card).toBeVisible();
    await expect(page.locator('#stop')).toBeVisible();
  };
  await page.locator('#nav-tools').click();
  await row.click();
  await still();
  await page.locator('#nav-tools').click();
  await page.locator('#settings-close').click();
  await still();
  await page.locator('#nav-tools').click();
  await page.keyboard.press('Escape');
  await still();

  // one Esc closes one thing
  await page.locator('#nav-tools').click();
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette-backdrop')).toBeHidden();
  await expect(backdrop).toBeVisible();
  await page.locator('#account-button').click();
  await expect(page.locator('#account-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#account-menu')).toBeHidden();
  await expect(backdrop).toBeVisible();
  await page.locator('.session-row .row-menu').first().click({ force: true });
  await expect(page.locator('.session-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.session-menu')).toHaveCount(0);
  await expect(backdrop).toBeVisible();

  // nothing opens behind the page
  await page.keyboard.press('Control+k');
  await page.locator('#palette-input').fill('Toggle artifacts');
  await page.keyboard.press('Enter');
  await still();
  await expect(page.locator('#artifacts')).toBeVisible();

  await card.getByRole('button', { name: 'Blue' }).click(); // the question could still be answered
  await expect(page.locator('.msg.assistant .body').last()).toContainText('Painting it.');
});
