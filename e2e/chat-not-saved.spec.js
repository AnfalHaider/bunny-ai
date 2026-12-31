/** The reply's chat file cannot be saved: the answer stays on screen with one line under it. Invented profile; the file is really made read-only. */
import { createServer } from 'node:http';
import { chmod, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';
import { dataDir } from './setup.js';

let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

/** A model server with three models: it waits `ms`, then says its words. `hold` says them and never ends. */
async function scripted({ ms = 0, hold = false } = {}) {
  const asked = [];
  const open = new Set();
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'bunny-code' }, { id: 'bunny-large' }, { id: 'bunny-small' }] })); }
      asked.push(JSON.parse(raw || '{}'));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      open.add(res);
      await new Promise((r) => setTimeout(r, ms));
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The whole answer.' }, finish_reason: hold ? null : 'stop' }] })}\n\n`);
      if (!hold) res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => { for (const res of open) res.destroy(); server.closeAllConnections?.(); server.close(r); }) };
}

test('a chat that cannot be saved keeps its answer on screen, with one line under it', async ({ page, request }) => {
  await resetProfile(request);
  model = await scripted({ ms: 2500 });
  await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: model.url } });
  await page.goto('/');
  await expect(page.locator('#picker-button')).toContainText('Best pick');
  await page.locator('#input').fill('Plan my week in a few lines');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#stop')).toBeVisible();
  const folder = join(dataDir, 'sessions');
  await expect.poll(() => model.asked.length).toBeGreaterThan(0); // the message is saved by now, the answer is not
  const files = (await readdir(folder)).filter((f) => f.endsWith('.json'));
  try {
    for (const f of files) await chmod(join(folder, f), 0o444);
    await expect(page.locator('#not-saved')).toContainText('could not save part of this chat', { timeout: 20_000 });
    await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
    await page.waitForTimeout(1500); // the page has had time to read the chat again
    await expect(page.locator('#messages .msg.assistant')).toContainText('The whole answer.');
    await expect(page.locator('#not-saved')).toHaveCount(1);
    await expect(page.locator('#error')).toBeEmpty();
    expect(model.asked.length).toBe(1);
  } finally { for (const f of files) await chmod(join(folder, f), 0o666).catch(() => {}); }
  // room again: the next message takes the line away, and everything is in the chat, in order
  await page.locator('#input').fill('And the week after');
  await page.locator('#input').press('Enter');
  await expect(page.locator('#messages .msg.assistant')).toHaveCount(2);
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await page.reload();
  await expect(page.locator('#messages .msg.assistant')).toHaveCount(2);
  await expect(page.locator('#messages .msg.user')).toHaveCount(2);
  await expect(page.locator('#not-saved')).toHaveCount(0);
});
