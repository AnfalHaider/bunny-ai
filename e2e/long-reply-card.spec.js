import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// A long reply with something above the message box (the trust card, a question, both, a box grown by long text): the last line of the chat can always be scrolled fully clear of it, a chat at its
// end stays at its end, and nothing is left under the box. Measured: the last paragraph's bottom is above the box area's top and the point on it hits the reply, not a card. Invented profile and folder.
const LONG = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ${'The quick brown fox jumps over the lazy dog. '.repeat(3)}`).join('\n\n');
const SIZES = [[360, 780], [640, 360], [1400, 900]];
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function chatWithLongReply(page, request, { steps = [], trust = true } = {}) {
  await resetProfile(request);
  const dir = mkdtempSync(join(tmpdir(), 'bunny-long-e2e-'));
  if (trust) writeFileSync(join(dir, 'AGENTS.md'), '# rules\nBe kind.\n');
  model = await heldProvider([{ final: LONG }, ...steps]);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await request.post('/api/folder/check', { data: { folder: dir } });
  const made = await (await request.post('/api/sessions', { data: { title: 'a long reply', folder: dir, workMode: 'code', permissionMode: 'accept' } })).json();
  return made.id;
}
const clear = (page) => page.evaluate(() => {
  const thread = document.getElementById('thread');
  const msgs = document.querySelectorAll('#messages .msg');
  const last = msgs[msgs.length - 1];
  const p = last?.querySelector('.body')?.lastElementChild ?? last;
  const b = p.getBoundingClientRect();
  const dock = document.querySelector('.dock').getBoundingClientRect();
  const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight;
  const tb = thread.getBoundingClientRect();
  if (b.bottom > tb.bottom || b.top < tb.top) p.scrollIntoView({ block: 'nearest' }); // the chat area can be only a few lines high: a person scrolls the last paragraph into it
  const b2 = p.getBoundingClientRect();
  const hit = document.elementFromPoint(Math.min(b2.left + 20, window.innerWidth - 4), Math.max(b2.top + 2, Math.min(b2.bottom - 4, tb.bottom - 4)));
  return { lastBottom: b.bottom, dockTop: dock.top, hitsReply: Boolean(hit && last.contains(hit)), atEnd, gap: dock.top - b.bottom, paraInView: b2.top >= tb.top - 1 && b2.bottom <= tb.bottom + 1 };
});
const settle = (page, ms = 1200) => page.waitForTimeout(ms);

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width, height }); });

    test('opening a chat with a long reply and the trust card: the last line is clear of the card; closing the card leaves no gap', async ({ page, request }) => {
      const id = await chatWithLongReply(page, request);
      await page.goto(`/?s=${id}`);
      await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
      await page.locator('#input').fill('write a lot');
      await page.locator('#send').click();
      await expect(page.locator('#messages .msg.assistant')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('#stop')).toBeHidden({ timeout: 30_000 }); // the reply has ended before the chat is opened again
      await settle(page);
      await page.goto(`/?s=${id}`); // opened again from the list: the card shows with the chat
      await expect(page.locator('#fr-trust-card')).toBeVisible({ timeout: 20_000 });
      await settle(page, 1500);
      const open = await clear(page);
      expect(open.hitsReply, 'the last line is on top, not under the card').toBe(true);
      expect(open.lastBottom, 'the last line ends above the box area').toBeLessThanOrEqual(open.dockTop + 1);
      expect(open.atEnd, 'the chat is at its end').toBeLessThanOrEqual(2);
      // a box grown by long text keeps the end clear too
      await page.locator('#input').fill(Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n'));
      await settle(page, 600);
      const grown = await clear(page);
      expect(grown.hitsReply, 'with a grown box').toBe(true);
      expect(grown.gap, 'with a grown box').toBeGreaterThanOrEqual(-1);
      await page.locator('#input').fill('');
      // the card closes: the end stays the end, no big empty gap
      await page.getByRole('button', { name: 'Not now' }).click();
      await expect(page.locator('#fr-trust-card')).toHaveCount(0);
      await settle(page, 600);
      const closed = await clear(page);
      expect(closed.hitsReply).toBe(true);
      expect(closed.atEnd).toBeLessThanOrEqual(2);
      expect(closed.gap, 'no big empty gap under the last line').toBeLessThan(120);
    });

    test('a question (ask card) after a long reply, with the trust card up too: the question and the last line of the reply are never under the box area', async ({ page, request }) => {
      const id = await chatWithLongReply(page, request, { steps: Array(3).fill({ tool: ['ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] }] }) });
      await page.goto(`/?s=${id}`);
      await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
      await page.locator('#input').fill('write a lot');
      await page.locator('#send').click();
      await expect(page.locator('#messages .msg.assistant')).toBeVisible({ timeout: 30_000 });
      await settle(page);
      await page.goto(`/?s=${id}`);
      await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
      await expect(page.locator('#fr-trust-card')).toBeVisible({ timeout: 20_000 });
      await page.locator('#input').fill('now ask me');
      await page.locator('#send').click();
      const q = page.locator('.question-card:not(.is-answered)');
      await expect(q).toBeVisible({ timeout: 30_000 });
      await settle(page, 1000);
      const where = await page.evaluate(() => {
        const t = document.getElementById('thread');
        const dock = document.querySelector('.dock').getBoundingClientRect();
        const lastEl = [...document.querySelectorAll('#messages > *')].pop().getBoundingClientRect();
        const c = document.querySelector('.question-card:not(.is-answered)').getBoundingClientRect();
        const hit = document.elementFromPoint(Math.min(c.left + 20, innerWidth - 4), Math.max(c.top + 4, Math.min(c.bottom - 4, t.getBoundingClientRect().bottom - 4)));
        return { atEnd: t.scrollHeight - t.scrollTop - t.clientHeight, lastBottom: lastEl.bottom, dockTop: dock.top, cardTop: c.top, hitsCard: Boolean(hit && hit.closest('.question-card')) };
      });
      expect(where.hitsCard, 'the question is on top, not under the box area').toBe(true);
      const end = await page.evaluate(() => { const t = document.getElementById('thread'); t.scrollTop = t.scrollHeight; const dock = document.querySelector('.dock').getBoundingClientRect(); const lastEl = [...document.querySelectorAll('#messages > *')].pop().getBoundingClientRect(); return { lastBottom: lastEl.bottom, dockTop: dock.top }; });
      expect(end.lastBottom, 'scrolled to its end, the chat ends above the box area').toBeLessThanOrEqual(end.dockTop + 1);
    });
  });
}
