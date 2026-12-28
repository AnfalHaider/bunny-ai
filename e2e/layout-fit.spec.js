import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// Design's first pictures found faults no test measured: the mascot over the heading or the top bar, the drawer's New chat and profile row scrolling away, a sheet under the phone bar with
// its last row out of reach. These checks MEASURE them (overlap, visible on the screen) at the sizes the pictures use, with a long chat list and a long name. Invented profile only.
const SIZES = [
  { name: '360', width: 360, height: 780 },
  { name: '412', width: 412, height: 800 },
  { name: 'land640', width: 640, height: 360 },
  { name: 'land740', width: 740, height: 360 },
  { name: 'win1100', width: 1100, height: 800 },
  { name: 'win1400', width: 1400, height: 900 },
];
const MODELS = [
  { providerId: 'harbor', providerName: 'Harbor', id: 'falcon-flash', displayName: 'Falcon Flash', freeKind: 'free', free: true, contextLength: 128000 },
  { providerId: 'quill', providerName: 'Quill', id: 'otter-3-coder', displayName: 'Otter 3 Coder', freeKind: null, free: false, contextLength: 128000 },
  { providerId: 'harbor', providerName: 'Harbor', id: 'willow-7b', displayName: 'Willow 7B', freeKind: 'free', free: true, contextLength: 128000 },
];
const LONG_NAME = 'Bartholomew-Alexander Featherstonehaugh';

const rectOf = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  if (!e) return null;
  const st = getComputedStyle(e);
  const b = e.getBoundingClientRect();
  if (st.display === 'none' || st.visibility === 'hidden' || b.width === 0) return null;
  return { l: b.left, t: b.top, r: b.right, b: b.bottom };
}, sel);
const overlap = (a, b) => a && b && a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
const freeBottom = (page) => page.evaluate(() => {
  const bar = document.querySelector('.pbar');
  const shown = bar && getComputedStyle(bar).display !== 'none';
  return shown ? bar.getBoundingClientRect().top : window.innerHeight;
});

test.beforeEach(async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { displayName: LONG_NAME, modelFilter: 'all' } });
  await page.route('**/api/models*', (route) => route.fulfill({ json: MODELS }));
});

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: size.width, height: size.height }); });

    test('new chat: the mascot never covers the heading or a control in the top bar', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('#greeting')).toBeVisible();
      const heading = await rectOf(page, '#greeting');
      const mascot = await rectOf(page, '.peek-anchor svg');
      if (mascot) {
        expect(overlap(heading, mascot), 'the mascot is over the heading').toBe(false);
        for (const rect of await page.evaluate(() => [...document.querySelectorAll('.topbar button, .topbar a')].map((e) => { const b = e.getBoundingClientRect(); const st = getComputedStyle(e); return st.display === 'none' || b.width === 0 ? null : { l: b.left, t: b.top, r: b.right, b: b.bottom }; }).filter(Boolean))) {
          expect(overlap(rect, mascot), 'the mascot is over a top bar control').toBe(false);
        }
      }
      if (size.height <= 560) expect(mascot, 'a short screen has no mascot').toBe(null);
    });

    test('the sidebar: New chat at the top and the profile row at the bottom stay on the screen while the chats scroll', async ({ page, request }) => {
      for (let i = 0; i < 24; i += 1) await request.post('/api/sessions', { data: { title: `A chat with a longer name number ${i}` } });
      await page.goto('/');
      if (size.width <= 760) await page.locator('#sidebar-toggle').click();
      await expect(page.locator('#new-chat')).toBeVisible();
      await page.waitForTimeout(500);
      for (const top of [0, 300, 100000]) {
        await page.evaluate((t) => { document.querySelector('.sidebar').scrollTop = t; }, top);
        const newChat = await rectOf(page, '#new-chat');
        const foot = await rectOf(page, '.sidebar-foot');
        expect(newChat.t, `New chat at scroll ${top}`).toBeGreaterThanOrEqual(0);
        expect(newChat.b, `New chat at scroll ${top}`).toBeLessThanOrEqual(size.height);
        expect(foot.b, `profile row at scroll ${top}`).toBeLessThanOrEqual(size.height + 1);
        expect(foot.t, `profile row at scroll ${top}`).toBeGreaterThan(newChat.b);
      }
    });

    test('menus and sheets end inside the free space: top on the screen, bottom above the phone bar, the last row reachable', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('#input')).toBeFocused();
      const check = async (what, selector) => {
        const panel = page.locator(selector).first();
        await expect(panel, what).toBeVisible();
        await page.waitForTimeout(500);
        const p = await rectOf(page, selector);
        const limit = await freeBottom(page);
        expect(p.t, `${what}: top edge on the screen`).toBeGreaterThanOrEqual(-1);
        expect(p.b, `${what}: bottom edge above the bar`).toBeLessThanOrEqual(limit + 1);
        return panel;
      };
      await page.locator('#picker-button').click();
      const sheet = await check('the model list', '.picker-panel');
      // Job and Effort are at the foot of the list: whole on the screen, not cut off by the bar
      const foot = await rectOf(page, '.picker-panel .picker-foot');
      expect(foot, 'the foot of the model list is shown').not.toBe(null);
      expect(foot.b).toBeLessThanOrEqual((await freeBottom(page)) + 1);
      await expect(sheet.locator('input[type="search"]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('.picker-panel')).toHaveCount(0);

      await page.locator('#mode-button').click();
      await check('the mode menu', '#mode-menu');
      const plan = page.locator('#mode-menu [data-mode="plan"]');
      await expect(plan).toHaveCount(1);
      await plan.scrollIntoViewIfNeeded();
      const planRect = await plan.evaluate((e) => { const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom }; });
      const menuRect = await rectOf(page, '#mode-menu');
      expect(planRect.t, 'Plan can be reached in the menu').toBeGreaterThanOrEqual(menuRect.t - 1);
      expect(planRect.b, 'Plan can be reached in the menu').toBeLessThanOrEqual(menuRect.b + 1);
      await page.keyboard.press('Escape');
    });
  });
}

// Design 11-code-chat-folder: a card that appears above the box (the trust question) must not hide the end of the reply: a thread that was at its end stays at its end.
test('a card that appears above the box does not cover the last of the reply', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await expect(page.locator('#input')).toBeFocused();
  await page.evaluate(() => {
    const host = document.getElementById('messages');
    for (let i = 0; i < 12; i += 1) { const m = document.createElement('div'); m.className = 'msg assistant'; m.textContent = `Reply line ${i} `.repeat(12); host.append(m); }
    const t = document.getElementById('main'); t.scrollTop = t.scrollHeight;
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => { const c = document.createElement('div'); c.id = 'fake-card'; c.style.cssText = 'height:260px;background:#eee'; document.querySelector('.dock').prepend(c); });
  await page.waitForTimeout(400);
  const gap = await page.evaluate(() => {
    const last = document.getElementById('messages').lastElementChild.getBoundingClientRect();
    return document.getElementById('fake-card').getBoundingClientRect().top - last.bottom;
  });
  const dock = await page.evaluate(() => document.querySelector('.dock').getBoundingClientRect().bottom);
  expect(dock, 'the card and the box are whole on the screen').toBeLessThanOrEqual(780 + 1);
  expect(gap, 'the last line of the reply ends above the card').toBeGreaterThanOrEqual(-1);
});
