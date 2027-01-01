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

// the long name does not stay for later files: with it, a long greeting can leave a model list no room (offline-local failed on that, 2026-12-31)
test.afterAll(async ({ request }) => { await request.put('/api/settings', { data: { displayName: '' } }); });

test.beforeEach(async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { displayName: LONG_NAME, modelFilter: 'all' } });
  await page.route('**/api/models*', (route) => route.fulfill({ json: MODELS }));
  await page.route('**/src/ui/greetings.js*', async (route) => { // the longest greeting, not a chance one
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/const line = pool\[[^;]*;/, "const line = 'Hey {name}, what are we burrowing into today?';") });
  });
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
      await expect(page.locator('#sessions .session-row')).toHaveCount(24); // the list is in before it is scrolled
      await page.waitForTimeout(500);
      for (const top of [0, 300, 100000]) {
        await page.evaluate((t) => { document.querySelector('.sidebar').scrollTop = t; }, top);
        const newChat = await rectOf(page, '#new-chat');
        const foot = await rectOf(page, '.sidebar-foot');
        if (size.height > 500) { // a short screen scrolls New chat with the list: only the profile row stays fixed there
          expect(newChat.t, `New chat at scroll ${top}`).toBeGreaterThanOrEqual(0);
          expect(newChat.b, `New chat at scroll ${top}`).toBeLessThanOrEqual(size.height);
        }
        expect(foot.b, `profile row at scroll ${top}`).toBeLessThanOrEqual(size.height + 1);
        if (size.height > 500) expect(foot.t, `profile row at scroll ${top}`).toBeGreaterThan(newChat.b);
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

// Design P: on the phone's Chats page the search field and New chat are both whole, not covered, and take a tap; the list scrolls under them.
for (const [name, width, height] of [['360', 360, 780], ['412', 412, 860], ['land740', 740, 360]]) {
  test(`${name}: the Chats page shows New chat and the search field whole, and the list scrolls under them`, async ({ page, request }) => {
    await resetProfile(request);
    for (let i = 0; i < 24; i += 1) await request.post('/api/sessions', { data: { title: `A chat with a longer name number ${i}` } });
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.locator('#phone-places [data-place="chats"]').click();
    await expect(page.locator('#app')).toHaveClass(/chats-page/);
    await page.waitForTimeout(500);
    const covered = (sel) => page.evaluate((s) => {
      const e = document.querySelector(s); const b = e.getBoundingClientRect();
      const pts = [[b.left + 8, b.top + b.height / 2], [b.left + b.width / 2, b.top + b.height / 2], [b.right - 8, b.top + b.height / 2], [b.left + b.width / 2, b.top + 3], [b.left + b.width / 2, b.bottom - 3]];
      return pts.filter(([x, y]) => { const t = document.elementFromPoint(x, y); return !(t && (t === e || e.contains(t) || t.contains(e) && t.tagName === 'SEARCH')); }).length;
    }, sel);
    for (const top of [0, 400, 100000]) {
      await page.evaluate((t) => { document.querySelectorAll('.sidebar, .sessions').forEach((e) => { e.scrollTop = t; }); window.scrollTo(0, t); }, top);
      for (const sel of ['#new-chat', '#search']) {
        const r = await rectOf(page, sel);
        expect(r, `${sel} is shown at scroll ${top}`).not.toBe(null);
        expect(r.t, `${sel} top at scroll ${top}`).toBeGreaterThanOrEqual(0);
        expect(r.b, `${sel} bottom at scroll ${top}`).toBeLessThanOrEqual(height);
        expect(await covered(sel), `${sel} is covered at scroll ${top}`).toBe(0);
      }
      const a = await rectOf(page, '#new-chat'); const s = await rectOf(page, '#search');
      expect(overlap(a, s), 'New chat and the search field do not overlap').toBe(false);
    }
    await page.locator('#search').click();
    await expect(page.locator('#search')).toBeFocused();
  });
}

// QA's pictures: the Workbench's open state was remembered across loads, so a phone came up with it over the whole chat. Where it covers the chat it opens only when asked; a wide window keeps remembering.
test('360: a remembered open Workbench does not cover a new page; opening it, then New chat, closes it; a wide window keeps its memory', async ({ page, request }) => {
  await resetProfile(request);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/');
  await expect(page.locator('#input')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('bunny.rail', '1'));
  await page.reload();
  await expect(page.locator('#rail')).toBeVisible(); // 1400: still remembered
  await page.setViewportSize({ width: 360, height: 780 });
  await page.reload();
  await expect(page.locator('#input')).toBeVisible();
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // a pane the start would open is open by now
  await page.waitForTimeout(400);
  expect(await rectOf(page, '#pane.is-open'), 'the Workbench is closed on a phone page load').toBe(null);
  const taps = await page.evaluate(() => { const b = document.getElementById('input').getBoundingClientRect(); const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return t === document.getElementById('input'); });
  expect(taps, 'the message box takes a tap').toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('bunny.rail')), 'the phone does not overwrite the wide window\'s memory').toBe('1');
  // open it on the phone, then start a new chat: closed again, and still nothing written
  await page.locator('#rail-toggle').evaluate((b) => b.click()); // the button's place on a phone is not what is checked here
  await expect(page.locator('#pane.is-open')).toBeVisible();
  await page.locator('#new-chat').evaluate((b) => b.click());
  await expect(page.locator('#pane.is-open')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('bunny.rail'))).toBe('1');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.reload();
  await expect(page.locator('#rail')).toBeVisible();
});

// Design E: on a phone all five modes show at once (a bottom sheet), on a new chat too; no scrolling needed to find Plan.
test('360x780: the mode menu shows all five rows at once on a new chat', async ({ page, request }) => {
  await resetProfile(request);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await expect(page.locator('#input')).toBeFocused();
  await page.locator('#mode-button').click();
  await expect(page.locator('#mode-menu')).toBeVisible();
  await page.waitForTimeout(500);
  const rows = await page.evaluate(() => {
    const m = document.getElementById('mode-menu').getBoundingClientRect();
    const bar = document.querySelector('.pbar')?.getBoundingClientRect().top ?? window.innerHeight;
    return { menu: { t: m.top, b: m.bottom }, bar, scrolls: document.getElementById('mode-menu').scrollHeight > document.getElementById('mode-menu').clientHeight + 2,
      rows: [...document.querySelectorAll('#mode-menu [data-mode]')].map((r) => { const b = r.getBoundingClientRect(); return { mode: r.dataset.mode, t: b.top, b: b.bottom }; }) };
  });
  expect(rows.rows.map((r) => r.mode)).toEqual(['smart', 'auto', 'ask', 'accept', 'plan']);
  for (const r of rows.rows) { expect(r.t, `${r.mode} top inside the menu`).toBeGreaterThanOrEqual(rows.menu.t - 1); expect(r.b, `${r.mode} bottom inside the menu and above the bar`).toBeLessThanOrEqual(Math.min(rows.menu.b, rows.bar) + 1); }
  expect(rows.scrolls, 'no scrolling is needed').toBe(false);
});

// Design Q: a short screen: in the drawer everything above the profile row scrolls together, so a chat far down the list can be reached and tapped.
test('640x360: a chat far down a long list can be reached and tapped in the drawer', async ({ page, request }) => {
  await resetProfile(request);
  for (let i = 0; i < 30; i += 1) await request.post('/api/sessions', { data: { title: `Chat number ${i}` } });
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('/');
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('#sessions .session-row')).toHaveCount(30); // the list is in before it is looked at
  await page.waitForTimeout(500);
  const last = page.locator('#sessions .session-row').last();
  await last.scrollIntoViewIfNeeded();
  const where = await last.evaluate((e) => { const b = e.getBoundingClientRect(); const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); const foot = document.querySelector('.sidebar-foot').getBoundingClientRect(); return { onRow: Boolean(t && (t === e || e.contains(t))), bottom: b.bottom, top: b.top, footTop: foot.top, vh: window.innerHeight }; });
  expect(where.onRow, 'the last chat is not covered').toBe(true);
  expect(where.bottom, 'above the profile row').toBeLessThanOrEqual(where.footTop + 1);
  expect(where.top).toBeGreaterThanOrEqual(0);
  await last.click();
  await expect(page.locator('#app')).not.toHaveClass(/sidebar-open/);
});

// Design: a soft fade above the profile row while the drawer's list has more below; gone at the end; it never catches a tap.
for (const scheme of ['light', 'dark']) {
  test(`360 (${scheme}): the drawer fades above the profile row while there is more below, not at the end`, async ({ page, request }) => {
    await resetProfile(request);
    for (let i = 0; i < 30; i += 1) await request.post('/api/sessions', { data: { title: `Chat number ${i}` } });
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/');
    await page.locator('#sidebar-toggle').click();
    await expect(page.locator('#sessions .session-row')).toHaveCount(30); // the list is in before it is measured
    await page.waitForTimeout(600);
    const fade = () => page.evaluate(() => { const st = getComputedStyle(document.querySelector('.sidebar-foot'), '::before'); return { on: document.querySelector('.sidebar').dataset.scrolls === '1', h: st.height, pe: st.pointerEvents, content: st.content }; });
    const start = await fade();
    expect(start.on, 'more below at the start').toBe(true);
    expect([start.h, start.pe]).toEqual(['24px', 'none']);
    await page.evaluate(() => { const s = document.querySelector('.sidebar'); s.scrollTop = s.scrollHeight; document.getElementById('sessions').scrollTop = 1e6; });
    await page.waitForTimeout(300);
    expect((await fade()).on, 'gone at the end').toBe(false);
  });
}
