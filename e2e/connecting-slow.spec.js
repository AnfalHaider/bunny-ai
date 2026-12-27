// A slow key save (a loaded computer): the button says it is connecting and cannot be pressed twice; the provider then appears.
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

test.beforeEach(async ({ request }) => { await resetProfile(request); });

test('Connect reads "Connecting…" and is off while the answer takes 7 seconds, then the provider is listed', async ({ page }) => {
  await page.route('**/api/providers/anthropic/connect', async (route) => { await new Promise((done) => setTimeout(done, 7000)); await route.continue(); });
  await page.goto('/src/ui/providers.html');
  await page.waitForSelector('#available .row');
  const all = page.locator('#show-all');
  if (await all.isVisible()) await all.click();
  await page.getByRole('button', { name: 'Connect Anthropic' }).click();
  await page.locator('#f-anthropic-apiKey').fill('sk-test-000000000000');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Connecting…' })).toBeDisabled();
  await expect(page.locator('#connected')).toContainText('Anthropic', { timeout: 20_000 });
});
