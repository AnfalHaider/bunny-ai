import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// Search everything: the latest chats before anything is typed, one row for Models (no separate Providers row), "Archived chats", and "Quick ask settings" in the desktop window only.

for (const [name, width, height] of [['1400', 1400, 900], ['360', 360, 780]]) {
  test.describe(name, () => {
    test.beforeEach(async ({ page, request }) => {
      await resetProfile(request);
      await page.setViewportSize({ width, height });
    });
    const open = async (page) => { await page.keyboard.press('Control+k'); await expect(page.locator('#palette-input')).toBeFocused(); };

    test('the latest chats come first before anything is typed, and one opens', async ({ page, request }) => {
      const a = await (await request.post('/api/sessions', { data: { title: 'Alpha chat' } })).json();
      await request.post('/api/sessions', { data: { title: 'Beta chat' } });
      await page.goto('/');
      await open(page);
      await expect(page.locator('.palette-item').first().locator('.palette-hint')).toHaveText('recent chat');
      await expect(page.locator('.palette-item .palette-hint', { hasText: /^recent chat$/ })).toHaveCount(2);
      await page.locator('.palette-item', { hasText: 'Alpha chat' }).click();
      await expect(page).toHaveURL(new RegExp(`\\?s=${a.id}$`));
      await open(page);
      await page.locator('#palette-input').fill('beta');
      await expect(page.locator('.palette-item .palette-hint', { hasText: /^chat$/ })).toHaveCount(1); // typed: matching chats, as before
    });

    test('Models is one row (no Providers row) and opens the Models page', async ({ page }) => {
      await page.goto('/');
      await open(page);
      await page.locator('#palette-input').fill('models');
      await expect(page.locator('.palette-item .palette-name', { hasText: /^Models$/ })).toHaveCount(1);
      await page.locator('#palette-input').fill('providers');
      await expect(page.locator('.palette-item .palette-name', { hasText: /^Providers$/ })).toHaveCount(0);
      await page.locator('#palette-input').fill('models');
      await page.locator('.palette-item', { hasText: /^Models/ }).first().click();
      await expect(page.locator('#settings-backdrop')).toBeVisible();
      await expect(page.locator('#settings-frame')).toHaveAttribute('src', /providers\.html/);
    });

    test('Archived chats shows the archived chats', async ({ page }) => {
      await page.goto('/');
      await open(page);
      await page.locator('#palette-input').fill('archived');
      await expect(page.locator('.palette-item .palette-name', { hasText: /^Archived chats$/ })).toHaveCount(1);
      await page.locator('.palette-item', { hasText: /^Archived chats/ }).click();
      await expect(page.locator('#archived-toggle')).toHaveAttribute('aria-pressed', 'true');
    });

    test('Quick ask settings is there in the desktop window only, and opens the Desktop settings', async ({ page }) => {
      await page.goto('/');
      await open(page);
      await page.locator('#palette-input').fill('quick ask');
      await expect(page.locator('.palette-item .palette-name', { hasText: 'Quick ask' })).toHaveCount(0); // a browser has no Quick ask bar
      await page.keyboard.press('Escape');
      await page.addInitScript(() => { window.bunnyDesktop = window.bunnyDesktop ?? { quickAsk: { take: async () => null, onNewChat: () => () => {} } }; });
      await page.reload();
      await open(page);
      await page.locator('#palette-input').fill('quick ask');
      await expect(page.locator('.palette-item .palette-name', { hasText: /^Quick ask settings$/ })).toHaveCount(1);
      await page.locator('.palette-item', { hasText: /^Quick ask settings/ }).click();
      await expect(page.locator('#settings-backdrop')).toBeVisible();
      await expect(page.locator('#settings-frame')).toHaveAttribute('src', /section=desktop/);
    });
  });
}
