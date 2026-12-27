import { test, expect } from '@playwright/test';
import { resetProfile, connectAndChat } from './helpers.js';

// SB7, the drawn Chats page on a phone: the sidebar's own list as a full page, with the bar still at the bottom. Pictures only when BUNNY_SHOTS_DIR is set.
const SHOTS = process.env.BUNNY_SHOTS_DIR;
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' }); };
const chats = (page) => page.locator('#phone-places [data-place="chats"]');
const app = (page) => page.locator('#app');

for (const [name, width, height, colorScheme] of [['360-light', 360, 780, 'light'], ['412-dark', 412, 860, 'dark'], ['landscape-light', 740, 360, 'light']]) {
  test(`${name}: Chats is a page of the sidebar's own list; Back, Esc and the chat's back arrow work`, async ({ page, request }) => {
    await resetProfile(request);
    await connectAndChat(page, 'seeds to order');
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height });

    // the back arrow of a chat leads to the page
    await page.locator('#chats-back').click();
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeFocused();
    await expect(chats(page)).toHaveAttribute('aria-current', 'page');
    for (const sel of ['#new-chat', '#incognito', '#search', '#sessions .session-row']) await expect(page.locator(sel).first()).toBeVisible();
    for (const sel of ['#nav-projects', '#nav-models', '#settings-open', '#sidebar-close']) await expect(page.locator(sel)).toBeHidden();
    await shot(page, `chats-page-${name}`);

    await page.locator('#search').fill('zebra crossing');
    await expect(page.locator('#sessions')).toContainText(/No .*match|Nothing/i);
    await shot(page, `chats-nohits-${name}`);

    await page.goBack();
    await expect(app(page)).not.toHaveClass(/chats-page|sidebar-open/);
    await expect(page.locator('.msg.user .body').last()).toHaveText('seeds to order'); // the same chat, not reloaded

    await page.locator('#chats-back').click();
    await expect(page.locator('#search')).toHaveValue('');
    await expect(page.locator('#sessions .session-row')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(app(page)).not.toHaveClass(/chats-page|sidebar-open/);

    // More shows its list alone, over the chat or over the page; a new chat from the page leaves it
    await page.locator('#chats-back').click();
    await page.locator('#new-chat').click();
    await expect(app(page)).not.toHaveClass(/chats-page|sidebar-open/);
    await chats(page).click();
    await page.locator('#phone-places [data-place="more"]').click();
    await expect(app(page)).not.toHaveClass(/chats-page|sidebar-open/);
    await expect(page.locator('#places-menu')).toBeVisible();
    await shot(page, `more-alone-${name}`);
    await chats(page).click();
    await expect(page.locator('#places-menu')).toBeHidden();
    await page.locator('#sessions .session-row a').first().click();
    await expect(page.locator('.msg.user .body').last()).toHaveText('seeds to order');
    await expect(app(page)).not.toHaveClass(/chats-page|sidebar-open/);

    // the plain drawer keeps its whole height: the profile row can be reached
    await page.locator('#sidebar-toggle').click();
    await expect(page.locator('#phone-places')).toBeHidden();
    await page.locator('#settings-open').scrollIntoViewIfNeeded();
    await expect(page.locator('#settings-open')).toBeInViewport();
    await shot(page, `drawer-${name}`);
  });
}

test('a wide window has no Chats page: the sidebar already shows the chats', async ({ page, request }) => {
  await resetProfile(request);
  await connectAndChat(page, 'wide');
  await expect(page.locator('#chats-back')).toBeHidden();
  await expect(page.locator('#phone-places')).toBeHidden();
});
