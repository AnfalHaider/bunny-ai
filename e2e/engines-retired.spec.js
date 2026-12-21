import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// ENGINES-OUT-1 (0.1.19): Claude Code and Codex are gone from the screens. The server answers here are stubbed (the e2e server still runs the old engine code for its own specs);
// the retired server itself is tested in test/engines-retired.test.js. Invented profile only.

const RETIRED_EMPTY = { retired: true, engines: [], leftovers: { programs: [], signIn: false, bytes: 0, any: false } };
const RETIRED_LEFT = { retired: true, engines: [], leftovers: { programs: [{ id: 'claude-code', name: 'Claude Code', bytes: 380e6 }, { id: 'codex', name: 'Codex', bytes: 390e6 }], signIn: true, bytes: 770e6, any: true } };

test.beforeEach(async ({ request }) => { await resetProfile(request).catch(() => {}); });

test('retired, nothing left: no engine chip in a Code chat and no Engines entry in Settings', async ({ page }) => {
  await page.route('**/api/engines', (route) => route.request().method() === 'GET' ? route.fulfill({ json: RETIRED_EMPTY }) : route.continue());
  await page.goto('/src/ui/index.html');
  await page.evaluate(() => localStorage.setItem('bunny.workMode', 'code'));
  await page.reload();
  await expect(page.locator('#engine-chip')).toBeHidden();
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await expect(page.locator('#settings-nav-list [data-section="engines"]')).toBeHidden();
});

for (const [name, width, scheme] of [['phone light', 390, 'light'], ['desktop dark', 1100, 'dark']]) {
  test(`retired, files left (${name}): the Engines page lists them, deletes nothing until the button is pressed, then says it is done`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: scheme });
    let left = true;
    const posts = [];
    await page.route('**/api/engines', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: left ? RETIRED_LEFT : RETIRED_EMPTY }) : route.continue()));
    await page.route('**/api/engines/cleanup', (route) => { posts.push(route.request().postDataJSON()); left = false; route.fulfill({ json: { ok: true } }); });
    await page.goto('/src/ui/index.html#settings');
    await page.goto('/src/ui/settings.html?embed=1&section=engines');
    await expect(page.locator('#engines-retired')).toBeVisible();
    await expect(page.locator('#engines-list')).toBeHidden();
    await expect(page.locator('#engines-left-list')).toContainText('Claude Code: the downloaded program');
    await expect(page.locator('#engines-left-list')).toContainText('Codex: the downloaded program');
    await expect(page.locator('#engines-left-list')).toContainText('380 MB');
    await expect(page.locator('#engines-left-sign')).toContainText('Claude Code sign-in');
    expect(posts).toEqual([]);
    // nothing overflows sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator('#engines-clean').click();
    await expect(page.locator('#engines-clean-said')).toContainText('Nothing from Claude Code or Codex is left on this PC.');
    expect(posts).toEqual([{ confirm: true }]);
    await expect(page.locator('#engines-clean')).toBeHidden();
  });
}
