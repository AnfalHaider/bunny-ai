import { test, expect } from '@playwright/test';
import { resetProfile, connectAnthropic } from './helpers.js';

// The page takes its time to start (the lists load one after another). A person who opens the model menu meanwhile keeps the focus in its search field:
// the composer takes the focus at the end of the start only if nobody has it. (Held back here: the abilities list, one of the late loads.)
test('the model menu opened while the page is still starting keeps the focus; the arrow keys and Enter choose', async ({ page, request }) => {
  await resetProfile(request);
  await connectAnthropic(page);
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route('**/api/abilities*', async (route) => { await held; await route.continue(); });
  await page.goto('/');
  await expect(page.locator('#picker-button')).toBeVisible();
  await page.locator('#picker-button').click();
  const search = page.locator('.picker-panel input[type="search"], .picker-panel input').first();
  await expect(search).toBeFocused();
  release();
  await page.waitForTimeout(1500); // the rest of the start runs to its end
  await expect(search, 'the composer did not take the focus from the menu').toBeFocused();
  const rows = page.locator('.picker-panel .picker-model');
  await expect(rows.first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const chosen = await page.locator('.picker-panel [aria-selected="true"]').getAttribute('data-model');
  await page.keyboard.press('Enter');
  await expect(page.locator('.picker-panel')).toHaveCount(0);
  expect(chosen).toBeTruthy();
});
