// A menu a person has open is not redrawn under the pointer: the redraw that typing asks for waits until the menu closes.
import { test, expect } from '@playwright/test';
import { resetProfile, connectAnthropic } from './helpers.js';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ request }) => { await resetProfile(request); });

/** Type, then open the model menu before the 250 ms redraw that typing asks for, and only then let that time pass. */
async function openBeforeTheRedraw(page, request) {
  await connectAnthropic(page);
  await page.clock.install();
  await page.goto('/');
  await expect(page.locator('#picker-button')).toBeVisible();
  await page.clock.runFor(1000);
  await page.locator('#input').fill('fix this bug in my code');
  await page.locator('#picker-button').click();
  await page.locator('#picker-button').evaluate((b) => { b.dataset.before = '1'; });
  await page.clock.runFor(600);
}

test('the open menu stays, and the chip is redrawn once it closes', async ({ page, request }) => {
  await openBeforeTheRedraw(page, request);
  await expect(page.locator('.picker-panel')).toBeVisible();
  await expect(page.locator('#picker-button')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.picker-panel')).toHaveCount(0);
  await expect(page.locator('#picker-button[data-before]')).toHaveCount(0); // caught up: a new chip
  await expect(page.locator('#picker-button')).toBeFocused();
});

test('closing the menu by pressing the chip keeps the focus on the chip that replaces it', async ({ page, request }) => {
  await openBeforeTheRedraw(page, request);
  await page.locator('#picker-button').click();
  await expect(page.locator('.picker-panel')).toHaveCount(0);
  await expect(page.locator('#picker-button')).toBeFocused();
});

test('a model can be chosen from the menu after the redraw time has passed', async ({ page, request }) => {
  await openBeforeTheRedraw(page, request);
  const item = page.locator('.picker-item[data-model]').last();
  const name = await item.locator('.model-name').textContent();
  await item.click();
  await expect(page.locator('.picker-panel')).toHaveCount(0);
  await expect(page.locator('#picker-button')).toContainText(name);
});

test('changing the job inside the menu still leaves exactly one menu, with that job in it', async ({ page, request }) => {
  await openBeforeTheRedraw(page, request);
  await page.locator('#job-select').selectOption('code');
  await expect(page.locator('.picker-panel')).toHaveCount(1);
  await expect(page.locator('#job-select')).toHaveValue('code');
  await expect(page.locator('#picker-button')).toHaveAttribute('aria-expanded', 'true');
});
