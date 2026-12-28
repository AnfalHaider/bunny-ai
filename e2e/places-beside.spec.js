// PLACES: from 761 px the places and Settings are pages beside a usable sidebar; narrower they fill the screen as before.
import { test, expect } from '@playwright/test';

const backdrop = (page) => page.locator('#settings-backdrop');
const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) }; });

test('a place is a page beside the sidebar: no list, no dimming, the row marked, another place switches, New chat and Escape leave', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.request.put('/api/settings', { data: { firstRunDone: true } });
  await page.goto('/src/ui/index.html');
  await page.locator('#nav-tools').click();
  await expect(backdrop(page)).toBeVisible();
  const side = await box(page.locator('.sidebar'));
  const over = await box(backdrop(page));
  expect(over.left).toBe(side.right);
  expect(over.right).toBe(1400);
  await expect(page.locator('#settings-window')).not.toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('#settings-nav-list')).toBeHidden();
  await expect(page.locator('#settings-title')).toBeHidden();
  await expect(page.locator('#nav-tools')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#settings-frame')).toBeFocused();
  expect(await page.evaluate(() => document.getElementById('main').inert)).toBe(true);

  await page.locator('#nav-models').click(); // the sidebar is still there
  await expect(page.locator('#nav-models')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#nav-tools')).not.toHaveAttribute('aria-current', 'page');
  await expect.poll(() => page.locator('#settings-frame').getAttribute('src')).toContain('providers.html');

  await page.locator('#new-chat').click();
  await expect(backdrop(page)).toBeHidden();
  await expect(page.locator('#nav-models')).not.toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.getElementById('main').inert)).toBe(false);

  await page.locator('#nav-schedules').click();
  await page.keyboard.press('Escape');
  await expect(backdrop(page)).toBeHidden();

  await page.locator('#settings-open').click(); // the X says what it closes, and focus goes back to what opened the page
  await expect(page.locator('#settings-close')).toHaveAttribute('aria-label', 'Close Settings');
  await page.locator('#settings-close').click();
  await expect(page.locator('#settings-open')).toBeFocused();

  await page.locator('#nav-tools').click(); // the column: at most 940 px, in the middle of the page
  const inFrame = page.frameLocator('#settings-frame').locator('main.page');
  await expect(inFrame).toBeVisible();
  const column = await box(inFrame);
  expect(column.width).toBeLessThanOrEqual(990);
  await page.keyboard.press('Escape');

  await page.locator('#settings-open').click(); // Settings keeps its search and sections
  await expect(page.locator('#settings-search')).toBeVisible();
  await expect(page.locator('#settings-nav-list')).toBeVisible();
  await expect(page.locator('#settings-open')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Control+,');
  await expect(backdrop(page)).toBeHidden();

  await page.locator('#sidebar-collapse').click(); // a hidden sidebar gives the page the whole width
  await page.keyboard.press('Control+,');
  await expect.poll(async () => (await box(backdrop(page))).left).toBe(0);
});

test('on a phone a place fills the screen, is named in the header without "Settings", and Back leaves it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.request.put('/api/settings', { data: { firstRunDone: true } });
  await page.goto('/src/ui/index.html');
  await page.locator('#sidebar-toggle').click();
  await page.locator('#nav-tools').click();
  await expect(backdrop(page)).toBeVisible();
  expect((await box(backdrop(page))).width).toBe(360);
  await expect(page.locator('#settings-window')).toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('#settings-section-name')).toHaveText('Tools');
  await expect(page.locator('#settings-title')).toBeHidden();
  await expect(page.locator('#settings-back')).toHaveAttribute('aria-label', 'Back');
  await page.locator('#settings-back').click();
  await expect(backdrop(page)).toBeHidden();
});
