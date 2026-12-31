import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// Design list 3 (J, K, L), measured: one round button in the box while a reply runs, the changed-files card's buttons in one style, and the new-chat screen gone the moment Send is pressed.
// Invented profile and an invented model stand-in only.
let model;
test.afterEach(async ({}) => { await model?.close().catch(() => {}); model = null; });

const box = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  if (!e) return null;
  const st = getComputedStyle(e);
  const b = e.getBoundingClientRect();
  if (st.display === 'none' || st.visibility === 'hidden' || b.width === 0 || b.height === 0) return null;
  return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
}, sel);

for (const width of [360, 1400]) {
  test(`${width}: while a reply runs there is one round button (Stop in Send's place) and the new-chat screen is gone at once`, async ({ page, request }) => {
    await resetProfile(request);
    model = await heldProvider([{ say: 'Working on it' }]);
    await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
    const made = await (await request.post('/api/sessions', { data: { title: 'an empty chat' } })).json();
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 });
    await page.goto(`/?s=${made.id}`);
    await expect(page.locator('#input')).toBeFocused();
    await expect(page.locator('#greeting')).toBeVisible();
    await page.locator('#input').fill('hello there');
    await page.locator('#send').click();
    // straight after Send (the reply is held back): no greeting, no mascot, no starter prompts
    expect(await box(page, '#greeting'), 'the greeting is gone straight after Send').toBe(null);
    expect(await box(page, '.peek-anchor svg'), 'the mascot is gone').toBe(null);
    expect(await box(page, '#prompt-suggestions'), 'the starter prompts are gone').toBe(null);
    await expect(page.locator('#stop')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await box(page, '#send'), 'Send is not drawn beside Stop').toBe(null);
    const stopAt = await box(page, '#stop');
    const mic = await box(page, '#voice');
    if (mic) expect(Math.abs(stopAt.t - mic.t), 'Stop is on the same line as the mic').toBeLessThan(12);
    // Stop ends the reply and Send comes back
    await page.locator('#stop').click();
    await expect(page.locator('#send')).toBeVisible();
    await expect(page.locator('#stop')).toBeHidden();
    const sendAt = await box(page, '#send');
    expect(Math.abs(stopAt.t - sendAt.t) < 2 && Math.abs(stopAt.l - sendAt.l) < 2, 'Stop sits exactly where Send comes back').toBe(true);
  });

  test(`${width}: the changed-files card's three buttons are one style, a touch target on a phone`, async ({ page, request }) => {
    await resetProfile(request);
    const dir = mkdtempSync(join(tmpdir(), 'bunny-card-e2e-'));
    model = await heldProvider([{ tool: ['write_file', { path: 'note.txt', content: 'hello\n' }] }, { final: 'Written.' }]);
    await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
    const made = await (await request.post('/api/sessions', { data: { title: 'a folder chat', folder: dir, permissionMode: 'accept' } })).json();
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 });
    await page.goto(`/?s=${made.id}`);
    await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
    await page.locator('#input').fill('write a note');
    await page.locator('#send').click();
    await expect(page.locator('.undo-bar > button')).toHaveCount(3, { timeout: 30_000 });
    await page.mouse.move(1, 1); await page.waitForTimeout(300); // no button under the pointer (a hover tint is not its style)
    const styles = await page.evaluate(() => [...document.querySelectorAll('.undo-bar > button')].map((b) => {
      const st = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      return { h: Math.round(r.height), border: st.borderTopWidth, bg: st.backgroundColor, radius: st.borderTopLeftRadius, deco: st.textDecorationLine, size: st.fontSize, text: b.textContent };
    }));
    for (const s of styles) {
      expect(s.border, `${s.text}: outlined`).toBe('1px');
      expect(s.deco, `${s.text}: not a plain underlined link`).toBe('none');
      expect(s.h, `${s.text}: height`).toBeGreaterThanOrEqual(width === 360 ? 44 : 36);
    }
    expect(new Set(styles.map((s) => `${s.h}|${s.border}|${s.bg}|${s.radius}|${s.size}`)).size, JSON.stringify(styles)).toBe(1);
  });
}

// While a question waits, a person can always stop: an empty box shows Stop, text typed as the answer shows Send, and Stop closes the card and ends the reply.
test('360: a waiting question: Stop with an empty box, Send with text, and Stop closes the card', async ({ page, request }) => {
  await resetProfile(request);
  model = await heldProvider([{ tool: ['ask_user', { question: 'Which colour?', choices: [{ label: 'Blue' }, { label: 'Green' }] }] }]);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  const made = await (await request.post('/api/sessions', { data: { title: 'a question' } })).json();
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/?s=${made.id}`);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await page.locator('#input').fill('paint it');
  await page.locator('#send').click();
  await expect(page.locator('.question-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#stop')).toBeVisible();
  expect(await box(page, '#send'), 'one button: Send is hidden while the box is empty').toBe(null);
  await page.locator('#input').fill('Blue please');
  await expect(page.locator('#send')).toBeVisible();
  expect(await box(page, '#stop'), 'one button: Stop is hidden once there is an answer to send').toBe(null);
  await page.locator('#input').fill('');
  await expect(page.locator('#stop')).toBeVisible();
  await page.locator('#stop').click();
  await expect(page.locator('.question-card:not(.is-answered)')).toHaveCount(0);
  await expect(page.locator('#send')).toBeVisible();
  await expect(page.locator('#stop')).toBeHidden();
});

// Security (N): "Don't allow" is plain, with a clear gap before it; "Allow for this chat" may stay outlined; a phone keeps 44 px.
for (const width of [360, 1400]) {
  test(`${width}: "Don't allow" is not dressed like the allowing buttons`, async ({ page, request }) => {
    await resetProfile(request);
    const dir = mkdtempSync(join(tmpdir(), 'bunny-deny-e2e-'));
    model = await heldProvider([{ tool: ['write_file', { path: 'a/note.txt', content: 'x\n' }] }, { final: 'ok' }]);
    await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
    const made = await (await request.post('/api/sessions', { data: { title: 'asking', folder: dir, permissionMode: 'ask' } })).json();
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?s=${made.id}`);
    await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
    await page.locator('#input').fill('write a note');
    await page.locator('#send').click();
    const card = page.locator('.live-permission');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await page.mouse.move(1, 1);
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => {
      const row = [...document.querySelectorAll('.live-permission .permission-actions button')].map((b) => { const st = getComputedStyle(b); const r = b.getBoundingClientRect(); return { text: b.textContent.trim(), cls: b.className, border: st.borderTopColor, bg: st.backgroundColor, h: Math.round(r.height), l: r.left, r: r.right, t: r.top, b: r.bottom }; });
      return row;
    });
    const deny = info.find((b) => /Don't allow|Deny/.test(b.text));
    const allow = info.find((b) => b.cls.includes('primary'));
    expect(deny.border, 'Don\'t allow has no outline').toBe('rgba(0, 0, 0, 0)');
    expect(allow.bg, 'the one filled button stays').not.toBe('rgba(0, 0, 0, 0)');
    const before = info[info.indexOf(deny) - 1];
    const gap = before.t === deny.t ? deny.l - before.r : deny.t - before.b; // beside it, or on the line above it
    expect(gap, 'a clear gap before it').toBeGreaterThanOrEqual(12);
    if (width === 360) expect(deny.h).toBeGreaterThanOrEqual(44);
  });
}
