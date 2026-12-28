import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// R7: Settings search finds one setting, through Bunny's own window (index.html), not only settings.html on its own.
const inFrame = (page, selector) => page.frameLocator('#settings-frame').locator(selector);
const row = (page, control) => inFrame(page, `.row:has(${control})`);
const zoom = '[data-key="uiZoom"]';

test.beforeEach(async ({ request }) => { await resetProfile(request); await request.put('/api/settings', { data: { statusLabels: true } }); });
test.afterEach(async ({ request }) => { await request.put('/api/settings', { data: { statusLabels: true } }); });

test('PC: typing shows the matching settings from all sections; Enter keeps them; clearing brings back what was open', async ({ page, request }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/src/ui/index.html');
  await page.locator('#settings-open').click();
  const search = page.locator('#settings-search');
  const frame = page.locator('#settings-frame');
  await page.locator('#settings-nav-list [data-section="about"]').click();
  await expect(frame).toHaveAttribute('src', /section=about/);

  await search.pressSequentially('Page zoom');
  await expect(row(page, zoom)).toBeVisible();
  await expect(row(page, '#display-name')).toBeHidden();
  await search.press('Enter');
  await expect(row(page, zoom)).toBeVisible();

  await search.fill('Label chats by status'); // a setting changed from the results is saved as usual
  await expect(inFrame(page, 'html')).toHaveAttribute('data-settings-filled', '1');
  await expect(row(page, '[data-key="statusLabels"]')).toBeVisible();
  await inFrame(page, '[data-key="statusLabels"]').evaluate((el) => el.click());
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).statusLabels).toBe(false);

  await search.fill('keep running in the tray'); // a plain browser doesn't get this one
  await expect(inFrame(page, '#q-none')).toBeVisible();
  await expect(row(page, '#close-to-tray')).toBeHidden();

  await search.fill('');
  await expect(frame).toHaveAttribute('src', /section=about$/); // what was open before the word was typed

  await page.locator('#settings-close').click();
  await page.locator('#nav-tools').click(); // a place page has no Settings list and no search
  await expect(frame).toHaveAttribute('src', /customize\.html/);
  await expect(search).toBeHidden();
  await page.locator('#settings-open').click();
  await search.fill('page zoom');
  await expect(row(page, zoom)).toBeVisible();
});

test('360 px: a button under the box opens the results; Back returns to the list with the word still there', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/src/ui/index.html');
  await page.locator('#sidebar-toggle').click();
  await page.locator('#settings-open').click();
  const win = page.locator('#settings-window');
  const search = page.locator('#settings-search');
  const go = page.locator('#settings-search-go');

  await expect(go).toBeHidden();
  await search.pressSequentially('page zoom');
  await expect(win).toHaveAttribute('data-page', 'list');
  await go.click();
  await expect(win).toHaveAttribute('data-page', 'section');
  await expect(page.locator('#settings-section-name')).toHaveText('Search');
  await expect(row(page, zoom)).toBeVisible();
  await page.locator('#settings-back').click();
  await expect(win).toHaveAttribute('data-page', 'list');
  await expect(search).toHaveValue('page zoom');
  await search.press('Enter'); // the keyboard's search key does the same as the button
  await expect(row(page, zoom)).toBeVisible();
  await page.locator('#settings-back').click();
  await search.fill('');
  await expect(go).toBeHidden();
});
