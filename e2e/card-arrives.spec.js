import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// A question or permission card that arrives at the end of a streamed long reply is in view; with the trust card up too, closing the trust card (the box area shrinks) keeps the waiting card in view.
// Measured at 360x780, 640x360 and 1400x900. Invented profile and folder.
const LONG = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ${'The quick brown fox jumps over the lazy dog. '.repeat(3)}`).join('\n\n');
const SIZES = [[360, 780], [640, 360], [1400, 900]];
const ASK = ['ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] }];
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function start(page, request, width, height, { steps, trust = false, mode = 'accept' }) {
  await resetProfile(request);
  const dir = mkdtempSync(join(tmpdir(), 'bunny-arrive-e2e-'));
  if (trust) writeFileSync(join(dir, 'AGENTS.md'), '# rules\nBe kind.\n');
  model = await heldProvider(steps);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await request.post('/api/folder/check', { data: { folder: dir } });
  const made = await (await request.post('/api/sessions', { data: { title: 'arrives', folder: dir, workMode: 'code', permissionMode: mode } })).json();
  await page.setViewportSize({ width, height });
  await page.goto(`/?s=${made.id}`);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  if (trust) await expect(page.locator('#fr-trust-card')).toBeVisible({ timeout: 20_000 });
  await page.locator('#input').fill('write a lot, then ask');
  await page.locator('#send').click();
}
const seen = (page, sel) => page.evaluate((s) => {
  const t = document.getElementById('thread');
  const tb = t.getBoundingClientRect();
  const card = document.querySelector(s);
  if (!card) return { card: false };
  const c = card.getBoundingClientRect();
  const btns = [...card.querySelectorAll('button')]; const btn = (s.includes('permission') ? btns[0] : btns[0])?.getBoundingClientRect();
  const last = btns[btns.length - 1]?.getBoundingClientRect();
  const hit = btn ? document.elementFromPoint(btn.left + btn.width / 2, btn.top + btn.height / 2) : null;
  return { card: true, anyIn: c.bottom > tb.top + 4 && c.top < tb.bottom - 4, lastIn: Boolean(last) && last.top >= tb.top - 1 && last.bottom <= tb.bottom + 1, titleIn: c.top >= tb.top - 1 && c.top < tb.bottom - 20, buttonsIn: Boolean(btn) && btn.top >= tb.top && btn.bottom <= tb.bottom + 1, tappable: Boolean(hit && card.querySelector('button')?.contains(hit)), wholeIn: c.top >= tb.top - 1 && c.bottom <= tb.bottom + 1, fits: c.height <= tb.height };
}, sel);

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test('at its end: the question that arrives after a streamed long reply is on screen', async ({ page, request }) => {
      await start(page, request, width, height, { steps: [{ lead: LONG, tool: ASK }, { tool: ASK }, { tool: ASK }] });
      await expect(page.locator('.question-card:not(.is-answered)')).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      const w = await seen(page, '.question-card:not(.is-answered)');
      expect(w.anyIn, 'the question is in view').toBe(true);
      if (w.fits) { expect(w.buttonsIn, 'the question\'s buttons are in view').toBe(true); expect(w.wholeIn, 'the whole card is in view').toBe(true); }
    });

    test('trust card and permission card up: "Not now" on the trust card keeps the permission card in view', async ({ page, request }) => {
      await start(page, request, width, height, { trust: true, mode: 'ask', steps: [{ lead: LONG, tool: ['run_command', { command: 'echo hello from the check' }] }, { final: 'done' }] });
      const perm = '.live-permission:not(.question-card)';
      await expect(page.locator(perm)).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('#fr-trust-card')).toBeVisible();
      await page.waitForTimeout(800);
      await page.locator('#fr-trust-card button', { hasText: /not now/i }).first().click();
      await expect(page.locator('#fr-trust-card')).toHaveCount(0);
      await page.waitForTimeout(1200);
      const w = await seen(page, perm);
      expect(w.anyIn, 'the permission card is in view after the trust card closed').toBe(true);
      if (w.fits) { expect(w.buttonsIn, 'its buttons are in view').toBe(true); expect(w.tappable, 'and take a tap').toBe(true); }
      await page.locator(`${perm} .permission-actions button.primary`).first().click();
      await expect(page.locator('#send')).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(700);
      const gap = await page.evaluate(() => { const t = document.getElementById('thread'); return t.scrollHeight - t.scrollTop - t.clientHeight; });
      expect(gap, 'after the answer the chat follows to its end as before').toBeLessThan(200);
    });
  });
}
