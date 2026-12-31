import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';

// The message box on a phone (Design's owner-b3): the model on its own row, then +, microphone, folder, mode and Send in one row, every target 44px. Invented profile.
const MODELS = [{ providerId: 'nvidia', providerName: 'NVIDIA', id: 'long-model', displayName: 'A Rather Long Model Name 5.5 Instruct', freeKind: 'free', free: true, contextLength: 128000 }];
test.beforeEach(async ({ request }) => { await resetProfile(request); });

for (const language of ['en', 'es', 'fr', 'ar']) {
  for (const width of [390, 360]) {
    test(`${language} at ${width} wide: the model's row, then one row of 44px controls`, async ({ page, request }) => {
      const folder = mkdtempSync(join(tmpdir(), 'bunny-e2e-a-long-folder-name-for-the-phone-'));
      expect((await request.post('/api/folder/check', { data: { folder } })).ok()).toBeTruthy();
      await request.put('/api/settings', { data: { modelFilter: 'all', language } });
      await page.route('**/api/models*', (r) => r.fulfill({ json: MODELS }));
      await page.setViewportSize({ width, height: 800 });
      await page.addInitScript(() => { localStorage.setItem('bunny.modelAuto', '1'); localStorage.setItem('bunny.workMode', 'code'); });
      const made = await (await request.post('/api/sessions', { data: { title: 'Phone box', folder } })).json();
      await page.goto(`/?s=${made.id}`);
      await expect(page.locator('#picker-button')).toContainText('A Rather Long Model Name');
      await page.locator('#input').fill('x'); // Send, not Stop
      await expect(page.locator('#branch-chip')).toBeVisible(); // Code mode is applied when the chat has loaded
      // one look at the page for all of them: the box moves while the new-chat screen settles
      const [picker, branch, ...row] = await page.evaluate(() => ['#picker-button', '#branch-chip', '#attach', '#voice', '#folder-chip', '#mode-button', '#send'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.width ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; }));
      for (const b of row) { expect(b.height).toBeGreaterThanOrEqual(44); expect(b.width).toBeGreaterThanOrEqual(44); expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5); expect(b.x).toBeGreaterThanOrEqual(-0.5); }
      const middle = (b) => Math.round(b.y + b.height / 2);
      expect(Math.max(...row.map(middle)) - Math.min(...row.map(middle))).toBeLessThanOrEqual(1);
      expect(picker.y + picker.height).toBeLessThanOrEqual(Math.min(...row.map((b) => b.y)));
      expect(picker.height).toBeGreaterThanOrEqual(44);
      expect(Number(await page.locator('#picker-button .label').evaluate((el) => getComputedStyle(el).fontWeight)), '"Best pick" is bold, as drawn').toBeGreaterThanOrEqual(700);
      // the branch (Code mode only) has its own line under the row
      expect(branch.height).toBeGreaterThanOrEqual(44);
      expect(branch.width).toBeGreaterThanOrEqual(44);
      expect(branch.y).toBeGreaterThanOrEqual(Math.max(...row.map((b) => b.y + b.height)));
      await expect(page.locator('#folder-chip')).toHaveAccessibleName(/bunny-e2e-a-long-folder-name/);
      await expect(page.locator('#folder-chip')).toHaveAttribute('title', /bunny-e2e-a-long-folder-name/);
      const name = await page.locator('#folder-text').boundingBox();
      if (width <= 360) expect(name.width).toBeLessThanOrEqual(1);
      else expect(name.width).toBeGreaterThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
}
