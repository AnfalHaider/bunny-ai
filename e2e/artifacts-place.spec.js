import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

test.beforeEach(async ({ request }) => { await resetProfile(request); });

test('R6: the Artifacts page lists, searches and names the one to open', async ({ page, request }) => {
  for (const data of [{ title: 'Delivery note', kind: 'markdown', content: 'Leave parcels at the side door.' }, { title: 'Stock count', kind: 'code', content: 'const tea = 12;' }]) {
    expect((await request.post('/api/artifacts', { data })).ok()).toBe(true);
  }
  await page.goto('/src/ui/artifacts.html');
  await expect(page.locator('.art-card b')).toHaveText(['Stock count', 'Delivery note']);
  await page.locator('#art-search').fill('parcels');
  await expect(page.locator('.art-card b')).toHaveText(['Delivery note']);
  await page.locator('#art-search').fill('zzz');
  await expect(page.locator('#art-said')).toHaveText('Nothing matches that search.');
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
