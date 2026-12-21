import { test, expect } from '@playwright/test';

// SIGN-IN-ONCE: Settings, "Clear browsing data (sign-ins and cookies)": a confirm that says what happens, then the panel's data goes; a failure says so and says you are still signed in.
// The desktop bridge is a stand-in (the real partition is checked in e2e/signin-once-window.mjs).
const bridge = (answer) => `window.__sent = []; window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}), browserView: { send: async (m) => { window.__sent.push(m); return ${answer}; } } };`;

test('Clear browsing data asks first; Cancel changes nothing; Clear sends one clearData and says it worked', async ({ page }) => {
  await page.addInitScript(bridge('{ ok: true }'));
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.getByText('Clear browsing data (sign-ins and cookies)')).toBeVisible();
  const confirm = page.locator('#browsing-data-confirm');
  await expect(confirm).toBeHidden();
  await page.locator('#clear-browsing-data').click();
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Sign out of every website in the browser panel?');
  await expect(page.locator('#browsing-data-no')).toBeFocused(); // the safe button has the focus
  await page.locator('#browsing-data-no').click();
  await expect(confirm).toBeHidden();
  expect(await page.evaluate(() => window.__sent)).toEqual([]);
  await page.locator('#clear-browsing-data').click();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden(); // Escape is Cancel
  expect(await page.evaluate(() => window.__sent)).toEqual([]);
  await page.locator('#clear-browsing-data').click();
  await page.locator('#browsing-data-yes').click();
  await expect(page.locator('#browsing-data-note')).toContainText('Cleared.');
  expect(await page.evaluate(() => window.__sent)).toEqual([{ op: 'clearData' }]);
  await expect(confirm).toBeHidden();
});

test('Clear browsing data that fails says so and says the person is still signed in', async ({ page }) => {
  await page.addInitScript(bridge("({ ok: false, error: 'The cookie store is locked' })"));
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await page.locator('#clear-browsing-data').click();
  await page.locator('#browsing-data-yes').click();
  await expect(page.locator('#browsing-data-note')).toContainText("Couldn't clear browsing data: The cookie store is locked. You are still signed in to those sites.");
});

test('In a plain browser tab (no desktop app) the Browser panel heading and its group are not shown', async ({ page }) => {
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.locator('#browser-panel-section')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Browser panel' })).toHaveCount(0);
});
