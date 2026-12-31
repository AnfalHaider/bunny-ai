// 0.1.28: a long chat opens quickly. It took 17 s at 1,000 messages: each message searched the whole list again, inside another search of the whole list.
import { test, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server/app.js';
import { memorySecretStore } from '../src/providers/connections.js';
import { E2E_TOKEN } from './setup.js';

const SESSION = 'aaaaaaaa-0000-4000-8000-000000001000';
const COUNT = 1000;
const CHECKPOINT_AT = 997; // the reply that changed files: only the messages before it offer "rewind to here"
const mid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const at = (i) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
const messages = Array.from({ length: COUNT }, (_, i) => ({
  id: mid(i), role: i % 2 ? 'assistant' : 'user', content: `Message number ${i}`, kind: 'text', attachments: [], at: at(i),
  ...(i % 2 ? { model: 'fake', providerId: 'fake' } : { origin: 'person' }),
  ...(i === CHECKPOINT_AT ? { checkpoint: { id: mid(5000), files: 1 } } : {}),
}));

test('a chat of 1,000 messages opens in a few seconds, and offers rewind exactly before the reply that changed files', async ({ page }) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-e2e-long-'));
  await mkdir(join(dataDir, 'sessions'));
  await writeFile(join(dataDir, 'sessions', `${SESSION}.json`), JSON.stringify({ id: SESSION, title: 'Long chat', parentId: null, projectId: null, folder: null, permissionMode: 'ask', pinned: false, archived: false, incognito: false, workMode: 'chat', createdAt: at(0), updatedAt: at(COUNT), messages }));
  const app = await createApp({ dataDir, fake: true, apiToken: E2E_TOKEN, secretStore: memorySecretStore(), discover: async () => [] });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  try {
    const began = Date.now();
    await page.goto(`http://127.0.0.1:${app.server.address().port}/?s=${SESSION}`);
    await expect(page.locator(`.msg[data-id="${mid(COUNT - 1)}"]`)).toBeVisible({ timeout: 25_000 });
    expect(Date.now() - began, 'ms to show the last message (about 1,000 on a quiet PC; 17,000 before)').toBeLessThan(8_000);
    await expect(page.locator('#messages [data-act="rewind"]')).toHaveCount(CHECKPOINT_AT);
    await expect(page.locator(`.msg[data-id="${mid(CHECKPOINT_AT - 1)}"] [data-act="rewind"]`)).toHaveCount(1);
    await expect(page.locator(`.msg[data-id="${mid(CHECKPOINT_AT)}"] [data-act="rewind"]`)).toHaveCount(0);
  } finally {
    app.server.closeAllConnections();
    await new Promise((done) => app.server.close(done));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
