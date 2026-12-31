// 0.1.28: a long chat opens quickly. It took 17 s at 1,000 messages: each message searched the whole list again, inside another search of the whole list.
// The test counts that searching, not seconds, so it says the same on a slow or a busy PC.
import { test, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server/app.js';
import { memorySecretStore } from '../src/providers/connections.js';
import { E2E_TOKEN } from './setup.js';

const SESSION = 'aaaaaaaa-0000-4000-8000-000000001000';
const COUNT = 250;
const CHECKPOINT_AT = 247; // the reply that changed files: only the messages before it offer "rewind to here"
const mid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const at = (i) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
const messages = Array.from({ length: COUNT }, (_, i) => ({
  id: mid(i), role: i % 2 ? 'assistant' : 'user', content: `Message number ${i}`, kind: 'text', attachments: [], at: at(i),
  ...(i % 2 ? { model: 'fake', providerId: 'fake' } : { origin: 'person' }),
  ...(i === CHECKPOINT_AT ? { checkpoint: { id: mid(5000), files: 1 } } : {}),
}));

test('opening a chat searches it no more than its length squared, and offers rewind exactly before the reply that changed files', async ({ page }) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-e2e-long-'));
  await mkdir(join(dataDir, 'sessions'));
  await writeFile(join(dataDir, 'sessions', `${SESSION}.json`), JSON.stringify({ id: SESSION, title: 'Long chat', parentId: null, projectId: null, folder: null, permissionMode: 'ask', pinned: false, archived: false, incognito: false, workMode: 'chat', createdAt: at(0), updatedAt: at(COUNT), messages }));
  const app = await createApp({ dataDir, fake: true, apiToken: E2E_TOKEN, secretStore: memorySecretStore(), discover: async () => [] });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  try {
    // every callback findIndex and some run while the page is opened
    await page.addInitScript(() => {
      window.looked = 0;
      for (const name of ['findIndex', 'some']) {
        const real = Array.prototype[name];
        Array.prototype[name] = function counted(fn, self) { return real.call(this, function each(...args) { window.looked += 1; return fn.apply(this, args); }, self); };
      }
    });
    await page.goto(`http://127.0.0.1:${app.server.address().port}/?s=${SESSION}`);
    await expect(page.locator(`.msg[data-id="${mid(COUNT - 1)}"]`)).toBeVisible();
    // about 1.5 × COUNT² now; more than 100 × COUNT² before
    expect(await page.evaluate(() => window.looked), 'searching done to open the chat').toBeLessThan(5 * COUNT * COUNT);
    await expect(page.locator('#messages [data-act="rewind"]')).toHaveCount(CHECKPOINT_AT);
    await expect(page.locator(`.msg[data-id="${mid(CHECKPOINT_AT - 1)}"] [data-act="rewind"]`)).toHaveCount(1);
    await expect(page.locator(`.msg[data-id="${mid(CHECKPOINT_AT)}"] [data-act="rewind"]`)).toHaveCount(0);
  } finally {
    app.server.closeAllConnections();
    await new Promise((done) => app.server.close(done));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
