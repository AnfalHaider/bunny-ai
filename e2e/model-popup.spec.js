import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// MB11/MB12: Job and Effort are chosen at the foot of the model popup (not in a row under the box).
const row = (providerId, providerName, id, displayName, freeKind) => ({ providerId, providerName, id, displayName, freeKind, free: freeKind === 'free', contextLength: 128000 });
const MODELS = [row('nvidia', 'NVIDIA', 'nemotron-3-ultra', 'NVIDIA: Nemotron 3 Ultra (free)', 'free'), row('quill', 'Quill', 'otter', 'Otter 3 Coder', null)];

test.beforeEach(async ({ request, page }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  await page.route('**/api/models*', (r) => r.fulfill({ json: MODELS }));
});

test('the model popup holds Job and Effort; nothing for them sits under the box; a Job choice keeps the popup open and is remembered', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#picker-button .label')).toBeVisible();
  await expect(page.locator('#effort-level')).toBeHidden();
  await expect(page.locator('#job-button')).toBeHidden();
  await page.locator('#picker-button').click();
  const job = page.locator('.picker-panel #job-select');
  await expect(job).toBeVisible();
  await expect(job).toHaveValue('auto');
  const effort = page.getByRole('radiogroup', { name: 'Effort' });
  await expect(effort.getByRole('radio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true');
  await effort.getByRole('radio', { name: 'High' }).click();
  await expect(effort.getByRole('radio', { name: 'High' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#effort-level')).toHaveValue('high');
  await job.selectOption('code');
  await expect(page.locator('.picker-panel #job-select')).toHaveValue('code'); // the popup is still open, showing the new job
  expect(await page.evaluate(() => localStorage.getItem('bunny.job'))).toBe('code');
  await page.keyboard.press('Escape');
  await expect(page.locator('.picker-panel')).toHaveCount(0);
  await page.reload();
  await page.locator('#picker-button').click();
  await expect(page.locator('.picker-panel #job-select')).toHaveValue('code');
});
