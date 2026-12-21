import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// 0.1.19 design pass 2 (Design's AUDIT.md, findings 12 to 21), on an invented profile.

test.beforeEach(async ({ request }) => { await resetProfile(request); });

test('12: the connector safety words show on the Connectors tab only, in one line with the rest behind a link', async ({ page }) => {
  await page.goto('/src/ui/customize.html');
  const safety = page.locator('#cz-safety');
  await expect(safety).toBeVisible();
  await expect(safety).toContainText('How connectors are checked');
  await expect(page.locator('#cz-how')).toBeHidden();
  await page.locator('#cz-how-link').click();
  await expect(page.locator('#cz-how')).toBeVisible();
  await expect(page.locator('#cz-how')).toContainText('read-only');
  await page.locator('.cz-tab[data-kind="skills"]').click();
  await expect(safety).toBeHidden();
  await page.locator('.cz-tab[data-kind="plugins"]').click();
  await expect(safety).toBeHidden();
  await page.locator('.cz-tab[data-kind="connectors"]').click();
  await expect(safety).toBeVisible();
  // spacing above the tabs: the gap between the words and the tab bar is more than a few pixels
  const gap = await page.evaluate(() => document.querySelector('.cz-bar').getBoundingClientRect().top - document.querySelector('#cz-safety').getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(16);
});

test('13 + 19: a schedule reads "every hour" / "every day" / "every N hours" / "every N min"; the form says it as you type; one "Add a memory" and one "Add a schedule"', async ({ page, request }) => {
  for (const [name, minutes] of [['Hourly', 60], ['Daily', 1440], ['Every3', 180], ['Odd', 45], ['Weekly', 10080]]) {
    const r = await request.post('/api/schedules', { data: { name, prompt: 'Say hello', everyMinutes: minutes } });
    expect(r.ok()).toBe(true);
  }
  await page.goto('/src/ui/automation.html');
  const list = page.locator('#schedule-list');
  await expect(list).toContainText('every hour · Say hello');
  await expect(list).toContainText('every day · Say hello');
  await expect(list).toContainText('every 3 hours · Say hello');
  await expect(list).toContainText('every 45 min · Say hello');
  await expect(list).toContainText('every week · Say hello');
  await expect(list).not.toContainText('1440 min');
  await expect(page.locator('#schedule-every-said')).toHaveText('= every hour');
  await page.locator('#schedule-every').fill('1440');
  await expect(page.locator('#schedule-every-said')).toHaveText('= every day');
  await page.locator('#schedule-every').fill('90');
  await expect(page.locator('#schedule-every-said')).toHaveText('= every 90 min');
  // 19: the same job is not offered twice
  await expect(page.getByRole('button', { name: 'Add a memory' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Add a schedule' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Remember', exact: true })).toHaveCount(0);
});

test('14: first-run card on a phone: the empty chat is padded by the message box height, so "Hide this" can scroll clear of it', async ({ page, request }) => {
  await request.put('/api/settings', { data: { firstRunDone: false } });
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/');
  await expect(page.locator('#first-run')).toBeVisible();
  const m = await page.evaluate(() => {
    const empty = document.getElementById('empty'); const box = document.getElementById('composer');
    return { pad: parseFloat(getComputedStyle(empty).paddingBottom), box: Math.ceil(box.getBoundingClientRect().height), set: empty.style.getPropertyValue('--composer-h') };
  });
  expect(m.set).toBe(`${m.box}px`);
  expect(m.pad).toBeGreaterThanOrEqual(m.box);
  await page.locator('#first-run .fr-skip').scrollIntoViewIfNeeded();
  const clear = await page.evaluate(() => document.querySelector('#first-run .fr-skip').getBoundingClientRect().bottom <= document.getElementById('composer').getBoundingClientRect().top + 1);
  expect(clear).toBe(true);
});

test('15: first-run card in Code mode: step 2 is "Choose a folder" with no "(optional)"; in Chat mode it keeps it', async ({ page, request }) => {
  await request.put('/api/settings', { data: { firstRunDone: false } });
  await page.goto('/');
  const step2 = page.locator('#first-run .fr-step').nth(1);
  await expect(step2).toContainText('Choose a folder (optional)');
  await page.locator('#mode-code').click();
  await expect(step2).not.toContainText('optional');
  await expect(step2).toContainText('Choose a folder');
  await page.locator('#mode-chat').click();
  await expect(page.locator('#first-run .fr-step').nth(1)).toContainText('(optional)');
});

test('16: Settings → Permissions: one paragraph, the rest behind "How rules work"', async ({ page }) => {
  await page.goto('/src/ui/settings.html?embed=1&section=permissions');
  const rules = page.locator('#perm-rules');
  const how = rules.locator('details.how-rules');
  await expect(how.locator('summary')).toHaveText('How rules work');
  await expect(how).not.toHaveAttribute('open', '');
  await expect(rules.locator('> p.lead')).toHaveCount(1);
  await expect(rules.locator('> p.lead')).toContainText('Deny always wins');
  await expect(how.locator('p.lead')).toHaveCount(4);
  await expect(how.locator('p.lead').first()).toBeHidden();
  await how.locator('summary').click();
  await expect(how.locator('p.lead').first()).toBeVisible();
});

test('17 + 18: Capabilities: the Brave key box shows its placeholder in full; Models: the busy paragraph is short and the hosts sit behind "What does Bunny check?"', async ({ page }) => {
  await page.goto('/src/ui/settings.html?embed=1&section=capabilities');
  const box = page.locator('#brave-key');
  const w = await box.evaluate((el) => ({ box: el.getBoundingClientRect().width, need: (() => { const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(el); c.font = `${cs.fontSize} ${cs.fontFamily}`; return c.measureText(el.placeholder).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight); })() }));
  expect(w.box).toBeGreaterThanOrEqual(w.need);
  await page.goto('/src/ui/settings.html?embed=1&section=models');
  const row = page.locator('.row', { has: page.locator('[data-cap="fallbackWhenBusy"]') });
  const desc = row.locator('[data-i18n="settings.fallbackDesc"]');
  expect((await desc.innerText()).length).toBeLessThan(200);
  await expect(row.locator('details summary')).toHaveText('What does Bunny check?');
  await expect(row.locator('details')).toContainText('www.gstatic.com');
});

test('20: an archived chat carries an "Archived" mark in the list', async ({ page, request }) => {
  const made = await (await request.post('/api/sessions', { data: { title: 'Old carrots' } })).json();
  await request.patch(`/api/sessions/${made.id}`, { data: { archived: true } });
  await page.goto('/');
  await page.locator('#archived-toggle').click();
  const row = page.locator('.session-row', { hasText: 'Old carrots' }).first();
  await expect(row.locator('.archived-tag')).toHaveText('Archived');
});

test('C: the phone drawer dims the page behind it, a tap on the dim area closes it, and it has a close mark', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto('/');
  await expect(page.locator('#sidebar-close')).toBeHidden();
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('#app.sidebar-open')).toHaveCount(1);
  const dim = await page.evaluate(() => { const cs = getComputedStyle(document.getElementById('app'), '::after'); return { position: cs.position, bg: cs.backgroundColor }; });
  expect(dim.position).toBe('fixed');
  expect(dim.bg).toMatch(/rgba\(0, 0, 0, 0\.4/);
  await expect(page.locator('#sidebar-close')).toBeVisible();
  await page.locator('#sidebar-close').click();
  await expect(page.locator('#app.sidebar-open')).toHaveCount(0);
  await expect(page.locator('#sidebar-toggle')).toBeFocused();
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('#app.sidebar-open')).toHaveCount(1);
  await page.mouse.click(360, 400);
  await expect(page.locator('#app.sidebar-open')).toHaveCount(0);
});

test('23: on a phone choosing a chat closes the drawer; the chat "..." menu closes when it opens the delete dialog (phone and desktop)', async ({ page, request }) => {
  const made = await (await request.post('/api/sessions', { data: { title: 'Carrot notes' } })).json();
  for (const size of [{ width: 375, height: 760 }, { width: 1100, height: 760 }]) {
    await page.setViewportSize(size);
    await page.goto('/');
    if (size.width < 700) await page.locator('#sidebar-toggle').click();
    await page.locator(`.session-row[data-session="${made.id}"]`).hover();
    await page.locator(`.session-row[data-session="${made.id}"] .row-menu`).click();
    await expect(page.locator('.session-menu')).toBeVisible();
    await page.locator('.session-menu').getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.locator('.confirm-modal')).toBeVisible();
    await expect(page.locator('.session-menu')).toHaveCount(0);
    await page.locator('.confirm-modal').getByRole('button', { name: 'Cancel' }).click();
  }
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto('/');
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('#app.sidebar-open')).toHaveCount(1);
  await page.locator(`.session-row[data-session="${made.id}"] .session-link`).click();
  await expect(page.locator('#app.sidebar-open')).toHaveCount(0);
  await expect(page.locator('#sidebar-toggle')).toHaveAttribute('aria-expanded', 'false');
});

test('24: Settings → Providers reads Connected, Bunny local, Popular providers, and the custom provider form last', async ({ page }) => {
  await page.goto('/src/ui/providers.html?embed=1');
  const order = await page.evaluate(() => [...document.querySelectorAll('main h2')].map((h) => h.textContent.trim()));
  const at = (re) => order.findIndex((t) => re.test(t));
  expect([at(/Connected/), at(/on this PC/), at(/Popular/), at(/custom provider/i)]).toEqual([0, 1, 2, 3]);
});

test('26 + 28 + 22: on a phone the delete dialog is centred and its buttons are at least 44 px high', async ({ page, request }) => {
  const made = await (await request.post('/api/sessions', { data: { title: 'Carrot notes' } })).json();
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto('/');
  await page.locator('#sidebar-toggle').click();
  await page.locator(`.session-row[data-session="${made.id}"] .row-menu`).click();
  await page.locator('.session-menu').getByRole('menuitem', { name: 'Delete' }).click();
  const m = await page.evaluate(() => {
    const card = document.querySelector('.confirm-modal').getBoundingClientRect();
    const hs = [...document.querySelectorAll('.confirm-modal .modal-foot .btn')].map((b) => Math.round(b.getBoundingClientRect().height));
    return { top: card.top, bottom: window.innerHeight - card.bottom, hs };
  });
  expect(Math.abs(m.top - m.bottom)).toBeLessThan(24);
  expect(Math.min(...m.hs)).toBeGreaterThanOrEqual(44);
});
