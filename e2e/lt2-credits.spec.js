import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

// LT-2: in Auto, a provider that answers "402 ... exceeds your available credits" does not end the chat: the next model that can do the job answers, the
// model that could not pay is left alone for a while, and the chip and the reply name the model that really answered. A scripted model server stands in
// for the provider (invented profile, no real traffic).

// In the invented profile every provider lists the offline catalogue (offline/bunny-code, -large, -small); chat goes to the scripted server below. RICH is the one that cannot pay.
const RICH = 'offline/bunny-code';
const CREDITS = '{"error":{"message":"This request\'s maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size."}}';
const frame = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
let server; let port; const hits = [];
let broke = new Set(); // models that answer 402
let tooLong = new Set(); // models whose window is smaller than the chat

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'offline/bunny-code' }] })); return; }
      const body = JSON.parse(raw || '{}');
      if (!body.model) { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{}'); return; }
      hits.push(body.model);
      if (tooLong.has(body.model)) { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"error":{"message":"This model\'s maximum context length is 8192 tokens. However, you requested 12000 tokens"}}'); return; }
      if (broke.has(body.model)) { res.writeHead(402, { 'content-type': 'application/json' }); res.end(CREDITS); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${frame({ content: `answer from ${body.model}` })}data: [DONE]\n\n`);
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

test.beforeEach(async ({ request, page }) => {
  hits.length = 0; broke = new Set(); tooLong = new Set();
  await resetProfile(request);
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  const added = await request.post('/api/providers/custom', { data: { name: `LT2 credits ${Date.now()}`, baseUrl: `http://127.0.0.1:${port}/v1` } });
  expect(added.ok()).toBeTruthy();
  const providerId = (await (await request.get('/api/providers')).json()).find((x) => x.custom).id;
  await page.goto('/');
  // Auto is on, and the model that answered last (so Auto asks it first) is the one that will run out of credits
  await page.evaluate(([id, rich]) => { localStorage.setItem('bunny.modelAuto', '1'); localStorage.setItem('bunny.workMode', 'chat'); localStorage.setItem('bunny.lastAnswered', JSON.stringify({ providerId: id, id: rich })); }, [providerId, RICH]);
  await page.goto('/');
  await expect(page.locator('#input')).toBeFocused();
});

async function send(page, text) {
  await page.locator('#input').fill(text);
  await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 30_000 });
}

test('Auto: a 402 (not enough credits) moves the run to the next model, which answers; the chip and the reply name it; the broke model is left alone', async ({ page }) => {
  broke.add(RICH);
  await expect(page.locator('#picker-button')).toContainText('Bunny Code'); // what Auto would ask first (the last model that answered)
  await send(page, 'hello there');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('answer from offline/bunny-');
  await expect(page.locator('.msg.assistant .body').last()).not.toContainText('answer from offline/bunny-code');
  await expect(page.locator('.auto-meta').last()).toContainText(/Bunny (Large|Small) \(offline\)/); // the note names models by display name
  await expect(page.locator('.auto-meta').last()).toContainText('has no credits left for this request'); // why rich-model was left
  await expect(page.locator('.msg.assistant.error, .msg-error')).toHaveCount(0);
  await expect(page.locator('#picker-button')).not.toContainText('Bunny Code'); // the chip shows the model that really answered, not the one that could not pay
  expect(hits.filter((m) => m === RICH).length).toBe(2); // RT3: asked once as set and once with less room (the 402 says to lower max_tokens), then left alone
  // the next message does not ask the model that could not pay again (it rests for a while)
  hits.length = 0;
  await send(page, 'and again');
  await expect(page.locator('.msg.assistant .body').last()).not.toContainText('answer from offline/bunny-code');
  expect(hits).not.toContain(RICH);
});

test('Auto: when every model answers 402 the chat says what to do next (add credits or choose another model)', async ({ page }) => {
  for (const m of ['offline/bunny-code', 'offline/bunny-large', 'offline/bunny-small']) broke.add(m);
  await send(page, 'hello there');
  const note = page.locator('.msg.assistant').last();
  await expect(note).toContainText('Add credits', { timeout: 20_000 });
  await expect(note).toContainText('choose another model');
});

test('Try again goes through the next models too: the model that answered before now has no credits, and another one answers', async ({ page }) => {
  await send(page, 'hello there');
  await expect(page.locator('.msg.assistant .body').last()).toContainText(`answer from ${RICH}`); // the last model that answered goes first
  broke.add(RICH);
  hits.length = 0;
  await page.locator('.msg.assistant').last().getByRole('button', { name: 'Retry' }).click();
  // the click starts the work a moment later: wait for the requests themselves, then for the answer
  await expect.poll(() => hits.length, { timeout: 30_000 }).toBeGreaterThan(1);
  expect(hits[0]).toBe(RICH);
  await expect(page.locator('#stop')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('.msg.assistant .body').last()).toContainText('answer from offline/bunny-');
  await expect(page.locator('.msg.assistant .body').last()).not.toContainText(`answer from ${RICH}`);
});

test('Auto: a model whose window is too small for the chat is left for the next one, and the reply says why', async ({ page }) => {
  tooLong.add(RICH);
  await send(page, 'hello there');
  await expect(page.locator('.msg.assistant .body').last()).toContainText('answer from offline/bunny-');
  await expect(page.locator('.msg.assistant .body').last()).not.toContainText(`answer from ${RICH}`);
  await expect(page.locator('.auto-meta').last()).toContainText('cannot take this much text');
});
