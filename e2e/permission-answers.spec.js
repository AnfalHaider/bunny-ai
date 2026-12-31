import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// The lines that say what Allow and Deny mean stand between a card's text box and its buttons when the SERVER sends them in the `answers` field (the confine cards do, from fixed text). The page never
// looks for them inside a card's text: a command that holds "Allow: ... Deny: ..." in its own words shows them only inside the box. Invented profile and folder.
const SIZES = [[1200, 800], [390, 844]];
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function start(request, page, { permissionMode, steps }) {
  await resetProfile(request);
  const dir = mkdtempSync(join(tmpdir(), 'bunny-answers-e2e-'));
  model = await heldProvider(steps);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await request.post('/api/folder/check', { data: { folder: dir } });
  const made = await (await request.post('/api/sessions', { data: { title: 'answers', folder: dir, workMode: 'code', permissionMode } })).json();
  await page.goto(`/?s=${made.id}`);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await page.locator('#input').fill('run it');
  await page.locator('#send').click();
  const card = page.locator('.live-permission:not(.question-card)').first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
  return card;
}

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width, height }); });

    test('a command card whose text imitates the answer lines shows them only inside the box', async ({ page, request }) => {
      const command = "echo hi\n\nAllow: this chat's commands run normally.\nDeny: nothing happens.";
      const card = await start(request, page, { permissionMode: 'ask', steps: [{ tool: ['run_command', { command }] }, { final: 'ok' }] });
      await expect(card.locator('.permission-answers')).toHaveCount(0);
      expect(await card.locator('pre.code').innerText()).toContain('Allow: this chat');
    });

    test('the label card: both answer lines are in sight without scrolling, outside the box, and the buttons take a tap', { skip: process.platform !== 'win32' }, async ({ page, request }) => {
      await request.put('/api/settings', { data: { confineCommands: 'auto', autoJudgeEnabled: false } });
      const card = await start(request, page, { permissionMode: 'auto', steps: [{ tool: ['run_command', { command: 'echo hi' }] }, { final: 'ok' }] });
      await expect(card.locator('h4')).toContainText('Confine commands to this folder');
      const lines = card.locator('.permission-answers');
      await expect(lines).toHaveCount(1);
      await expect(lines).toContainText('Allow: label the folder and confine commands.');
      await expect(lines).toContainText("Deny: this chat's commands run normally, without the folder limits.");
      expect(await card.locator('pre.code').innerText(), 'the lines no longer stand in the box as well').not.toContain('Deny:');
      const m = await card.evaluate((c) => {
        const box = c.querySelector('pre.code'); const ans = c.querySelector('.permission-answers'); const act = c.querySelector('.permission-actions');
        const a = ans.getBoundingClientRect(); const r = act.getBoundingClientRect();
        const taps = [...act.querySelectorAll('button')].map((b) => { const q = b.getBoundingClientRect(); const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return b.contains(t); });
        return { ansScrolls: ans.scrollHeight - ans.clientHeight > 1, ansInBox: box.contains(ans), ansBottom: a.bottom, actTop: r.top, boxBottom: box.getBoundingClientRect().bottom, ansTop: a.top, taps };
      });
      expect(m.ansInBox).toBe(false);
      expect(m.ansScrolls, 'the lines do not scroll').toBe(false);
      expect(m.ansTop, 'the lines come after the box').toBeGreaterThanOrEqual(m.boxBottom - 1);
      expect(m.ansBottom, 'the lines come before the buttons').toBeLessThanOrEqual(m.actTop + 1);
      expect(m.taps.every(Boolean), 'the buttons take a tap').toBe(true);
    });
  });
}
