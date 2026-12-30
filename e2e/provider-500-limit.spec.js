import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

// A provider that answers 500 to everything gets at most 3 requests for one message, all its models counted together. Invented profile.
let server;
test.afterEach(async () => { server?.closeAllConnections(); await new Promise((r) => (server ? server.close(r) : r())); server = null; });

test('three requests to a failing provider for one message, not one set of tries for each model', async ({ page, request }) => {
  test.setTimeout(120_000);
  await resetProfile(request);
  const asked = [];
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'one-model' }, { id: 'two-model' }] })); }
      asked.push(JSON.parse(raw).model);
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"error":{"message":"internal"}}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await request.post('/api/providers/custom', { data: { name: 'Failing', baseUrl: `http://127.0.0.1:${server.address().port}/v1` } });
  await page.goto('/');
  await page.locator('#input').fill('hello');
  await page.locator('#send').click();
  await expect(page.locator('.error-note')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#stop')).toBeHidden({ timeout: 90_000 });
  console.log('asked', asked.join(','));
  expect(asked.length).toBe(3);
});
