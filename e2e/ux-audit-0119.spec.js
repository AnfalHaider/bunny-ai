import { test, expect } from '@playwright/test';
import { resetProfile, connectAndChat, dialogTrapped } from './helpers.js';

// UX-AUDIT 0.1.19 (Design's audit, items 3, 4, 5, 6, 8, 10, 11), on an invented profile.

test.beforeEach(async ({ request }) => { await resetProfile(request); });

test('5 + 11: Ctrl+/ opens the shortcuts list; Tab stays inside it, the page behind is inert, Esc closes it and focus goes back', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html[data-focus-trap="1"]')).toBeAttached();
  await page.locator('#input').focus();
  await page.keyboard.press('Control+/');
  const dialog = page.locator('#shortcuts-backdrop [role="dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Keyboard shortcuts');
  await expect(dialog).toContainText('Open the command palette');
  await expect(dialog).toContainText('Save and resend, while editing a message');
  await dialogTrapped(page, '#shortcuts-backdrop'); // the trap holds it from the next frame: no Tab before that
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#shortcuts-backdrop')))).toBe(true);
  }
  expect(await page.evaluate(() => document.getElementById('input').closest('[inert]') !== null), 'the composer is inert while the dialog is open').toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#input')).toBeFocused();
  expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
});

test('11: the command palette lists Keyboard shortcuts', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+k');
  await page.locator('#palette-input').fill('shortcuts');
  await page.locator('.palette-item', { hasText: 'Keyboard shortcuts' }).click();
  await expect(page.locator('#shortcuts-backdrop')).toBeVisible();
});

test('5: Settings keeps focus inside, and Esc closes it and gives focus back to the button that opened it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html[data-focus-trap="1"]')).toBeAttached();
  await page.locator('#input').focus();
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await dialogTrapped(page, '#settings-backdrop');
  expect(await page.evaluate(() => document.getElementById('input').closest('[inert]') !== null)).toBe(true);
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#settings-backdrop')))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  await expect(page.locator('#input')).toBeFocused();
  expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
});

test('4 + 6: editing a message: Esc cancels, Ctrl+Enter saves and resends, a failed save says so and keeps the text; Retry and Rewind have different icons', async ({ page }) => {
  await connectAndChat(page, 'first question');
  const edit = () => page.locator('.msg.user .msg-actions button[data-act="edit"]').last().click();
  await edit();
  await expect(page.locator('.edit-hint')).toContainText('Esc cancels');
  await page.locator('.edit-box').fill('changed my mind');
  await page.keyboard.press('Escape');
  await expect(page.locator('.edit-box')).toHaveCount(0);
  await expect(page.locator('.msg.user .body').last()).toHaveText('first question');

  await edit();
  await page.locator('.edit-box').fill('will not save');
  await page.route('**/api/sessions/*/messages/*', (route) => (route.request().method() === 'PATCH' ? route.abort() : route.continue()));
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.edit-error')).toContainText('Not saved');
  await expect(page.locator('.edit-box')).toHaveValue('will not save');
  await page.unroute('**/api/sessions/*/messages/*');

  await page.locator('.edit-box').fill('a corrected question');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.msg.user .body').last()).toHaveText('a corrected question');
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });

  // the two icons are different drawings
  const retry = await page.locator('.msg.assistant .msg-actions button[data-act="retry"] svg').last().innerHTML();
  expect(retry).toContain('M21 12a9 9 0 1 1');
  expect(await page.evaluate(async () => (await (await fetch('./chat.js')).text()).includes("rewind: '<path")), 'Rewind has its own icon').toBe(true);
});

test('3: a setting that fails to save is put back and says "Not saved"', async ({ page }) => {
  await page.goto('/src/ui/settings.html?embed=1&section=appearance');
  await expect(page.locator('html[data-settings-filled="1"]')).toBeAttached();
  const box = page.locator('input.pref[type="checkbox"]').first();
  const before = await box.isChecked();
  await page.route('**/api/settings', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await box.evaluate((el) => el.closest('label')?.click() ?? el.click());
  await expect(page.locator('.sv.sv-bad')).toContainText('Not saved');
  expect(await box.isChecked(), 'the switch went back').toBe(before);
});

test('8: the empty lists on the Automation page say what they are for and offer one action; "MCP servers" is "Connected tools"', async ({ page }) => {
  await page.goto('/src/ui/automation.html');
  await expect(page.locator('h2', { hasText: 'Connected tools' })).toBeVisible();
  await expect(page.locator('h2', { hasText: 'MCP servers' })).toHaveCount(0);
  // design-pass2 (19): the empty lists of Memory and Schedules add no button of their own; the form's button is the only "Add a memory" / "Add a schedule"
  await expect(page.locator('.empty-list button', { hasText: 'Add a connected tool' })).toBeVisible();
  for (const name of ['Add a memory', 'Add a schedule']) { await expect(page.locator('.empty-list button', { hasText: name })).toHaveCount(0); await expect(page.getByRole('button', { name })).toHaveCount(1); }
  await page.locator('.empty-list button', { hasText: 'Add a connected tool' }).click();
  await expect(page.locator('#mcp-name')).toBeFocused();
});

test.describe('10: touch targets', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the chips under the message box are at least 44 px high on a phone', async ({ page }) => {
    await page.goto('/');
    for (const sel of ['#mode-button', '#effort-level', '#job-button']) {
      const h = (await page.locator(sel).boundingBox())?.height ?? 0;
      expect(h, sel).toBeGreaterThanOrEqual(43.5);
    }
  });
});
