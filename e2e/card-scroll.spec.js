import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// A card above the message box (trust, folder, permission): its text scrolls inside it, its buttons stay on screen and take a tap, the whole text can be reached (also by keyboard), a soft fade shows only
// while there is more, and a card that fits is not cut. Measured at 360x780, 640x360 and 1400x900. Invented profile and folder.
const SIZES = [[360, 780], [640, 360], [1400, 900]];
const LONG = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of a long explanation the person has to read before saying yes.`).join(' ');
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

/** Everything about one card: buttons on screen and tappable, text reachable, fade only while more, keyboard scroll. */
async function checkCard(page, selector, { long, mayFit = false }) {
  const card = page.locator(selector).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(600);
  const info = () => card.evaluate((c) => {
    const actions = c.querySelector('.permission-actions, .fr-acts');
    const buttons = [...actions.querySelectorAll('button')].filter((b) => b.offsetParent);
    const vh = window.innerHeight;
    const taps = buttons.map((b) => { const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { onScreen: r.top >= 0 && r.bottom <= vh + 1, hit: Boolean(t && (t === b || b.contains(t))) }; });
    const fade = getComputedStyle(actions, '::before');
    const holder = [...c.children].find((k) => k === actions || k.contains(actions)); // the actions may sit inside a block of the card
    const before = [...c.children].filter((k) => k.offsetParent && (k.compareDocumentPosition(holder) & Node.DOCUMENT_POSITION_FOLLOWING));
    const inner = holder !== actions ? [...holder.children].filter((k) => k !== actions && k.offsetParent) : [];
    const lastText = (inner[inner.length - 1] ?? before[before.length - 1])?.getBoundingClientRect();
    const cr = c.getBoundingClientRect(); const ar = actions.getBoundingClientRect();
    return { overflow: c.scrollHeight - c.clientHeight > 4, top: c.scrollTop, max: c.scrollHeight - c.clientHeight, marked: c.dataset.scrolls === '1', fadeOn: fade.content !== 'none' && fade.height === '24px', fadePe: fade.pointerEvents, tabindex: c.getAttribute('tabindex'), taps, lastTextBottom: lastText?.bottom, actionsTop: ar.top, cardBottom: cr.bottom, h: cr.height, vh };
  });
  const a = await info();
  for (const t of a.taps) { expect(t.onScreen, 'every button is on screen').toBe(true); expect(t.hit, 'every button takes a tap').toBe(true); }
  if (!long) {
    expect(a.overflow, 'a card that fits is not cut and has no scrollbar').toBe(false);
    expect(a.marked, 'no fade when it fits').toBe(false);
    return;
  }
  if (mayFit && !a.overflow) { expect(a.marked, 'no fade when it fits').toBe(false); return; }
  expect(a.overflow, 'the long text scrolls inside the card').toBe(true);
  expect(a.marked && a.fadeOn, 'the fade shows while there is more').toBe(true);
  expect(a.fadePe).toBe('none');
  expect(a.tabindex, 'the scrolling text can be reached by keyboard').toBe('0');
  // keyboard: focus the card and page down
  await card.focus();
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(300);
  expect((await info()).top, 'PageDown scrolls the text').toBeGreaterThan(a.top);
  // to the end by scrolling: the whole text can be reached, buttons still on screen, the fade is gone
  await card.evaluate((c) => { c.scrollTop = c.scrollHeight; });
  await page.waitForTimeout(400);
  const end = await info();
  expect(end.marked, 'no fade at the end').toBe(false);
  expect(end.lastTextBottom, 'the end of the text is above the buttons').toBeLessThanOrEqual(end.actionsTop + 1);
  for (const t of end.taps) { expect(t.onScreen).toBe(true); expect(t.hit).toBe(true); }
}

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width, height }); });

    test('the trust card: whole when it fits (360x780), scrolling with its buttons in sight when its text is long', async ({ page, request }) => {
      await resetProfile(request);
      const dir = mkdtempSync(join(tmpdir(), 'bunny-card-e2e-'));
      writeFileSync(join(dir, 'AGENTS.md'), '# rules\nBe kind.\n');
      model = await heldProvider([{ final: 'ok' }]);
      await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
      await request.post('/api/folder/check', { data: { folder: dir } });
      const made = await (await request.post('/api/sessions', { data: { title: 'trust', folder: dir, workMode: 'code', permissionMode: 'accept' } })).json();
      await page.goto(`/?s=${made.id}`);
      if (width === 360 && height === 780) await checkCard(page, '#fr-trust-card', { long: false }); // about 230 px: shown whole
      else await expect(page.locator('#fr-trust-card')).toBeVisible({ timeout: 30_000 });
      await page.evaluate((text) => { const c = document.getElementById('fr-trust-card'); const p = document.createElement('p'); p.textContent = text; const acts = c.querySelector('.fr-acts, .permission-actions'); acts.parentElement.insertBefore(p, acts); }, LONG);
      await checkCard(page, '#fr-trust-card', { long: true });
    });

    test('a permission card with a long command', async ({ page, request }) => {
      await resetProfile(request);
      const dir = mkdtempSync(join(tmpdir(), 'bunny-card-e2e-'));
      const command = Array.from({ length: 30 }, (_, i) => `echo "step ${i + 1} of a long command that goes on and on"`).join(' && ');
      model = await heldProvider([{ tool: ['run_command', { command }] }, { final: 'ok' }]);
      await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
      await request.post('/api/folder/check', { data: { folder: dir } });
      const made = await (await request.post('/api/sessions', { data: { title: 'permission', folder: dir, workMode: 'code', permissionMode: 'ask' } })).json();
      await page.goto(`/?s=${made.id}`);
      await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
      await page.locator('#input').fill('run it');
      await page.locator('#send').click();
      // a permission card stands in the chat, which scrolls: no height limit, no inner scroll, the command stands above its buttons
      const card = page.locator('.live-permission:not(.question-card)').first();
      await expect(card).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(500);
      const m = await card.evaluate((c) => { const code = c.querySelector('pre.code'); const act = c.querySelector('.permission-actions'); return { maxH: getComputedStyle(c).maxHeight, inner: c.scrollHeight - c.clientHeight, codeBottom: code?.getBoundingClientRect().bottom, actTop: act.getBoundingClientRect().top, hasCode: Boolean(code), sticky: getComputedStyle(act).position }; });
      expect(m.maxH, 'no height limit in the chat').toBe('none');
      expect(m.inner, 'no inner scroll').toBeLessThanOrEqual(2);
      expect(m.hasCode, 'the command is shown').toBe(true);
      expect(m.codeBottom, 'the command stands above its buttons').toBeLessThanOrEqual(m.actTop + 1);
      expect(m.sticky, 'buttons are in the card\'s flow').not.toBe('sticky');
    });

    test('the folder card with a long reason', async ({ page, request }) => {
      await resetProfile(request);
      const dir = mkdtempSync(join(tmpdir(), 'bunny-card-e2e-'));
      await request.post('/api/folder/check', { data: { folder: dir } });
      await page.addInitScript(() => { window.bunnyDesktop = { pickFiles: async () => ({ ok: true, files: [] }), pickFolder: async () => null, pickRecentFolder: async () => ({ ok: false }) }; });
      await page.goto('/');
      await expect(page.locator('#input')).toBeVisible();
      // the card the folder step draws (the same element the app builds), with a long reason added to its text
      await page.evaluate(async (text) => {
        const dock = document.querySelector('.dock');
        const card = document.createElement('div');
        card.className = 'permission-prompt live-permission capability-card folder-card';
        card.innerHTML = '<p class="capability-eyebrow">Working folder</p><h4>Work in this folder?</h4><p></p><div class="permission-actions"><button class="primary">Work here</button><button>Not now</button></div>';
        card.querySelector('p:not(.capability-eyebrow)').textContent = text;
        dock.insertBefore(card, document.getElementById('composer'));
      }, LONG);
      await checkCard(page, '.dock > .folder-card', { long: true });
    });
  });
}
