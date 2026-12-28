import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// A page that has been in use (a long chat followed, another chat opened, a card answered): the next reply is followed to its end and no "Bunny is waiting" button shows; a person who scrolls up by
// wheel, touch-like drag or PageUp during a reply is not pulled back. Invented profile and folder.
const LONG = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ${'The quick brown fox jumps over the lazy dog. '.repeat(3)}`).join('\n\n');
const ASK = ['ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] }];
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });
test.use({ viewport: { width: 1100, height: 700 } });

async function start(page, request, steps) {
  await resetProfile(request);
  const dir = mkdtempSync(join(tmpdir(), 'bunny-follow-e2e-'));
  model = await heldProvider(steps);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await request.post('/api/folder/check', { data: { folder: dir } });
  const made = await (await request.post('/api/sessions', { data: { title: 'first chat', folder: dir, workMode: 'code', permissionMode: 'accept' } })).json();
  await page.goto(`/?s=${made.id}`);
  return made.id;
}
const gap = (page) => page.evaluate(() => { const t = document.getElementById('thread'); return Math.round(t.scrollHeight - t.scrollTop - t.clientHeight); });
const say = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#send').click(); };
/** The reply has finished streaming and the chat is at (or within the working line of) its end. */
const followed = async (page, label) => {
  await expect(page.locator('#send')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(700);
  expect(await gap(page), label).toBeLessThan(200);
  await expect(page.locator('#waiting-jump')).toHaveCount(0);
};

test('long chat, New chat, send: the reply is followed', async ({ page, request }) => {
  await start(page, request, [{ lead: LONG }, { lead: LONG }]);
  await say(page, 'one'); await followed(page, 'first reply followed');
  await page.locator('#new-chat').click();
  await expect(page.locator('#messages .msg')).toHaveCount(0);
  await say(page, 'two'); await followed(page, 'the reply after New chat is followed');
});

test('long chat, open another chat, send: the reply is followed', async ({ page, request }) => {
  const id = await start(page, request, [{ lead: LONG }, { lead: LONG }, { lead: LONG }]);
  await say(page, 'one'); await followed(page, 'first reply followed');
  await page.locator('#new-chat').click();
  await say(page, 'two'); await followed(page, 'second chat followed');
  await page.locator(`.session-row[data-session="${id}"]`).first().click();
  await expect(page.locator('#messages .msg').first()).toBeVisible();
  await page.waitForTimeout(500);
  await say(page, 'three'); await followed(page, 'the reply after opening another chat is followed');
});

test('a card answered in the middle of a reply: the rest is still followed, no waiting button', async ({ page, request }) => {
  await start(page, request, [{ lead: LONG, tool: ASK }, { lead: LONG }]);
  await say(page, 'ask me');
  const q = page.locator('.question-card:not(.is-answered)');
  await expect(q).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#waiting-jump')).toHaveCount(0);
  await q.locator('.question-choice').first().click();
  await followed(page, 'after the answer the rest of the reply is followed');
});

test('scrolling up during a reply by wheel or PageUp is respected', async ({ page, request }) => {
  await start(page, request, [{ lead: LONG, leadMs: 60 }, { lead: LONG, leadMs: 60 }]);
  for (const how of ['wheel', 'pageup']) {
    await say(page, how);
    await page.waitForFunction(() => document.getElementById('thread').scrollTop > 500, null, { timeout: 15_000, polling: 10 });
    if (how === 'wheel') { await page.mouse.move(600, 300); await page.mouse.wheel(0, -2500); } else { await page.locator('#messages .msg').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {}); await page.keyboard.press('PageUp'); await page.keyboard.press('PageUp'); await page.keyboard.press('PageUp'); }
    await page.waitForTimeout(150);
    const left = await gap(page);
    expect(left, `${how} moved the chat away from its end`).toBeGreaterThan(300);
    await expect(page.locator('#send')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(500);
    expect(await gap(page), `${how}: not pulled back to the end`).toBeGreaterThan(300);
    await page.locator('#new-chat').click();
  }
});

test('a question that arrives while the person is typing does not take the keyboard', async ({ page, request }) => {
  await start(page, request, [{ lead: LONG.slice(0, 600), tool: ASK }]);
  await say(page, 'ask me');
  await page.locator('#input').click();
  await page.keyboard.type('half a sentence');
  await expect(page.locator('.question-card:not(.is-answered)')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.activeElement?.id), 'the message box keeps the keyboard').toBe('input');
  await page.keyboard.type('!');
  await expect(page.locator('#input')).toHaveValue('half a sentence!');
  await expect(page.locator('.question-card:not(.is-answered)')).toBeVisible(); // Enter has not answered it
});
