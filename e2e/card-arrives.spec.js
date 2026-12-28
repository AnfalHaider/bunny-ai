import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// A question that arrives at the end of a streamed long reply: a chat that was at its end shows the question (title and buttons) on arrival; a person who had scrolled up is not pulled down and
// has a visible way down that says Bunny is waiting. Streaming text keeps following. Measured at 360x780, 640x360 and 1400x900. Invented profile and folder.
const LONG = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ${'The quick brown fox jumps over the lazy dog. '.repeat(3)}`).join('\n\n');
const SIZES = [[360, 780], [640, 360], [1400, 900]];
const ASK = ['ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] }];
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function start(page, request, width, height) {
  await resetProfile(request);
  const dir = mkdtempSync(join(tmpdir(), 'bunny-arrive-e2e-'));
  model = await heldProvider([{ lead: LONG, tool: ASK }, { tool: ASK }, { tool: ASK }]);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await request.post('/api/folder/check', { data: { folder: dir } });
  const made = await (await request.post('/api/sessions', { data: { title: 'arrives', folder: dir, workMode: 'code', permissionMode: 'accept' } })).json();
  await page.setViewportSize({ width, height });
  await page.goto(`/?s=${made.id}`);
  await page.locator('#input').fill('write a lot, then ask');
  await page.locator('#send').click();
}
const seen = (page) => page.evaluate(() => {
  const t = document.getElementById('thread');
  const tb = t.getBoundingClientRect();
  const card = document.querySelector('.question-card:not(.is-answered)');
  if (!card) return { card: false, atEnd: t.scrollHeight - t.scrollTop - t.clientHeight };
  const c = card.getBoundingClientRect();
  const btn = card.querySelector('button')?.getBoundingClientRect();
  const fits = c.height <= tb.height;
  return { card: true, atEnd: t.scrollHeight - t.scrollTop - t.clientHeight, titleIn: c.top >= tb.top - 1 && c.top < tb.bottom - 20, buttonsIn: Boolean(btn) && btn.top >= tb.top && btn.bottom <= tb.bottom + 1, wholeIn: c.top >= tb.top - 1 && c.bottom <= tb.bottom + 1, fits };
});

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test('at its end: the question that arrives after a streamed long reply is on screen', async ({ page, request }) => {
      await start(page, request, width, height);
      await expect(page.locator('.question-card:not(.is-answered)')).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      const w = await seen(page);
      expect(w.titleIn, 'its title is in view').toBe(true);
      if (w.fits) { expect(w.buttonsIn, 'the question\'s buttons are in view').toBe(true); expect(w.wholeIn, 'the whole card is in view').toBe(true); }
    });

    test('scrolled up: not pulled down; a way down that says Bunny is waiting', async ({ page, request }) => {
      await start(page, request, width, height);
      await expect(page.locator('#messages .msg.assistant')).toBeVisible({ timeout: 30_000 });
      await page.waitForFunction(() => document.getElementById('thread').scrollTop > 600, null, { timeout: 15_000, polling: 10 });
      await page.mouse.move(Math.round(width / 2), height <= 400 ? 60 : 200);
      await page.mouse.wheel(0, -4000); // the person scrolls up to read while the reply is still coming
      await expect(page.locator('.question-card:not(.is-answered)')).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      const top = await page.evaluate(() => document.getElementById('thread').scrollTop);
      expect(top, 'a person who scrolled up is not pulled down').toBeLessThan(400);
      const way = page.locator('#waiting-jump');
      await expect(way, 'a visible way down that says Bunny is waiting').toBeVisible();
      await expect(way).toContainText(/waiting/i);
      await way.click();
      await page.waitForTimeout(600);
      const w = await seen(page);
      expect(w.titleIn, 'after the tap the question is in view').toBe(true);
      if (w.fits) expect(w.buttonsIn, 'and its buttons').toBe(true);
      await expect(way).toBeHidden();
    });
  });
}
