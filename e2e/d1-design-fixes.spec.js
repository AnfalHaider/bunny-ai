import { test, expect } from '@playwright/test';

import { resetProfile } from './helpers.js';

// D1 (design review 0.1.4): five small screen fixes the owner approved on 2026-11-16.

test.beforeEach(async ({ request }) => {
  await resetProfile(request);
});

test('with no model, the empty chat offers one "Add a provider" button', async ({ page }) => {
  await page.goto('/');
  const cta = page.locator('#empty-text button.empty-cta'); // a button since UX-AUDIT 2: it opens Settings over the chat, not another page
  await expect(cta).toHaveText('Add a provider');
  await cta.click();
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await expect.poll(() => page.locator('#settings-frame').getAttribute('src')).toContain('providers.html'); // on Providers
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  await expect(page.locator('#empty-text')).not.toContainText('No models yet');
});

test('the Providers page order is Connected, Bunny local, Popular providers, and the custom provider form last (design-pass2, 24)', async ({ page }) => {
  await page.goto('/src/ui/providers.html');
  // R6: the headings as drawn, and "Use another server" (the custom provider form) after them all
  const names = await page.evaluate(() => [...document.querySelectorAll('main h2, #custom-details > summary')].map((h) => h.textContent.trim()));
  const at = (re) => names.findIndex((n) => re.test(n));
  expect(at(/^Connected/)).toBeGreaterThanOrEqual(0);
  expect(at(/^On this PC/)).toBeGreaterThan(at(/^Connected/));
  expect(at(/^More providers/)).toBeGreaterThan(at(/^On this PC/));
  expect(at(/^Use another server/)).toBeGreaterThan(at(/^More providers/));
  expect(at(/^Use another server/)).toBe(names.length - 1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the Settings section list is a list page, not a sideways row of pills (phone layout v3)', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.getElementById('settings-open').click());
    const list = page.locator('#settings-nav-list');
    await expect(list).toBeVisible();
    expect(await list.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('column');
    await expect(page.locator('#settings-search')).toBeVisible();
    const row = page.locator('#settings-nav-list .nav-row').first();
    expect(await row.evaluate((el) => getComputedStyle(el).borderRadius)).not.toBe('999px');
  });

  test('the Add button of each Schedules form sits whole inside its dialog', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 700 });
    await page.goto('/src/ui/automation.html');
    for (const [tab, open, dialog] of [['Schedules', '#new-schedule', '#schedule-dialog'], ['When something happens', '#new-rule', '#hook-dialog']]) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await page.locator(open).click();
      const [button, box] = [await page.locator(`${dialog} button[type="submit"]`).boundingBox(), await page.locator(dialog).boundingBox()];
      expect(button.x).toBeGreaterThanOrEqual(box.x);
      expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
      await page.keyboard.press('Escape');
    }
  });
});

test('the hopping bunny takes its colour from the accent tokens', async ({ page }) => {
  await page.goto('/');
  const fills = await page.evaluate(() => {
    const host = document.createElement('div');
    host.className = 'bunny-working';
    host.innerHTML = '<svg class="bunny-mark"><path class="ear"/><path class="face"/><circle class="eye"/><circle class="nose"/></svg>';
    document.body.append(host);
    const css = (sel, prop) => getComputedStyle(host.querySelector(sel))[prop];
    const probe = document.createElement('i');
    probe.style.color = 'var(--accent)';
    document.body.append(probe);
    return { face: css('.face', 'fill'), accent: getComputedStyle(probe).color, ear: css('.ear', 'fillOpacity'), eye: css('.eye', 'fill') };
  });
  expect(fills.face).toBe(fills.accent);
  expect(fills.ear).toBe('0.55');
  expect(fills.eye).not.toBe(fills.face);
});
