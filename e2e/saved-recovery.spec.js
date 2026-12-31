/** The band for a file Bunny could not read, and the card for one it set aside, as a person meets them. Each test has a Bunny of its own on a made-up folder. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { createApp } from '../src/server/app.js';
import { memorySecretStore } from '../src/providers/connections.js';
import { E2E_TOKEN } from './setup.js';

const HALF = '{"permissionRules":{"global":[{"kind":"command"';

async function bunny(files) {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-e2e-recovery-'));
  for (const [name, text] of Object.entries(files)) await writeFile(join(dataDir, name), text);
  const app = await createApp({ dataDir, fake: true, apiToken: E2E_TOKEN, secretStore: memorySecretStore(), discover: async () => [] });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  const stop = async () => {
    await new Promise((done) => { app.server.close(() => done()); app.server.closeAllConnections?.(); });
    await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  return { dataDir, stop, url: `http://127.0.0.1:${app.server.address().port}/` };
}

for (const width of [1280, 390]) {
  test(`damaged settings: the band stays until the last good settings are restored (${width} wide)`, async ({ page }) => {
    const b = await bunny({ 'settings.json': HALF, 'settings.json.lastgood': '{"theme":"light"}' });
    try {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(b.url);
      const band = page.locator('#recovery-band');
      await expect(band).toContainText('Bunny could not read your settings');
      await page.reload();
      await expect(band).toBeVisible();
      expect(await readFile(join(b.dataDir, 'settings.json'), 'utf8')).toBe(HALF);
      const restore = band.getByRole('button', { name: 'Restore last good settings' });
      await expect(restore).toBeInViewport();
      await restore.click();
      await expect(band).toBeHidden();
      expect(JSON.parse(await readFile(join(b.dataDir, 'settings.json'), 'utf8')).theme).toBe('light');
    } finally { await b.stop(); }
  });
}

test('start fresh asks first, and the band goes only after the yes', async ({ page }) => {
  const b = await bunny({ 'hooks.json': '[{"id":' });
  try {
    await page.goto(b.url);
    const band = page.locator('#recovery-band');
    await expect(band).toContainText('Bunny could not read your hooks');
    await band.getByRole('button', { name: 'Start fresh' }).click();
    await expect(page.getByText('Your hooks go back to an empty list.')).toBeVisible();
    expect(await readFile(join(b.dataDir, 'hooks.json'), 'utf8')).toBe('[{"id":');
    await page.getByRole('dialog').getByRole('button', { name: 'Start fresh' }).click();
    await expect(band).toBeHidden();
  } finally { await b.stop(); }
});

test('a saved list that could not be read gets a card that stays until Got it', async ({ page }) => {
  const b = await bunny({ 'memory.json': '[{"id":' });
  try {
    await page.goto(b.url);
    const cards = page.locator('#store-notices');
    await expect(cards).toContainText('memory.json.unreadable-');
    await page.reload();
    await expect(cards).toBeVisible();
    await cards.getByRole('button', { name: 'Got it' }).click();
    await expect(cards).toBeHidden();
    await page.reload();
    await expect(cards).toBeHidden();
  } finally { await b.stop(); }
});
