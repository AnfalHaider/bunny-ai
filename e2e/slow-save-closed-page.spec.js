import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// A page closed while a slow settings save is still running stays closed. Invented profile.
test('a slow settings save does not reopen the page that was closed', async ({ page, request }) => {
  await resetProfile(request);
  await page.goto('/');
  await page.locator('#settings-open').click();
  const frame = page.frameLocator('#settings-frame');
  await expect(frame.locator('#confine-commands')).toBeAttached();
  // a save that is still on its way, as the page reports it
  await page.evaluate(() => { const w = document.getElementById('settings-frame').contentWindow; w.bunnyPendingSaves = new Set([new Promise((done) => setTimeout(done, 1500))]); });
  await page.locator('#nav-projects').click(); // another page asked for: it waits for the save
  await page.locator('#settings-close').click();
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  await page.waitForTimeout(2500);
  await expect(page.locator('#settings-backdrop')).toBeHidden();
});
