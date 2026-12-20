import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';

// E4: a scheduled task's "Paused: …" / "The last run failed: …" is its own line under the description and shows the whole reason (wrapping), at phone and desktop width.
const base = { prompt: 'Summarise the news about rabbits and send me the three most important items', everyMinutes: 60, providerId: 'openai', model: 'gpt-4o', permissionMode: 'plan', folder: null, lastRun: '2026-12-21T08:00:00.000Z', createdAt: '2026-12-01T00:00:00.000Z' };
const paused = { ...base, id: '11111111-1111-4111-8111-111111111111', name: 'Morning news', enabled: false, failures: 3, lastFailed: true, lastResult: 'failed: The provider answered 402: Insufficient credits to run this model', pausedAt: base.lastRun, noticeSeen: true, pausedReason: '3 runs in a row failed. The last: The provider answered 402: Insufficient credits to run this model' };
const failed = { ...base, id: '22222222-2222-4222-8222-222222222222', name: 'Evening check', enabled: true, failures: 1, lastFailed: true, lastResult: 'stopped: terminated', noticeSeen: true };

for (const [width, theme] of [[390, 'light'], [390, 'dark'], [1100, 'light'], [1100, 'dark']]) {
  test(`the status is on its own line and not cut off (${width}px, ${theme})`, async ({ page, request }) => {
    await resetProfile(request);
    await page.route('**/api/schedules', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: [paused, failed] }) : route.continue())); // the rows the server's list gives for these two states
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/src/ui/automation.html');
    const lines = page.locator('#schedule-list .tr-status');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toContainText('Insufficient credits to run this model');
    await expect(lines.nth(1)).toContainText('The last run failed: terminated');
    for (const i of [0, 1]) expect(await lines.nth(i).evaluate((el) => getComputedStyle(el).color), 'a failed or paused row stays on --bad').toBe(await page.evaluate(() => { const p = document.createElement('span'); p.style.color = 'var(--bad)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; }));
    for (const i of [0, 1]) {
      const fit = await lines.nth(i).evaluate((el) => ({ clipped: el.scrollHeight > el.clientHeight + 1, lines: Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)), color: getComputedStyle(el).color }));
      expect(fit.clipped, `status ${i} is not cut off`).toBe(false);
      expect(fit.lines).toBeLessThanOrEqual(5);
    }
    const dim = page.locator('#schedule-list .tr-l2').first();
    expect(await dim.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe('nowrap'); // "every N min · prompt" stays one truncated line
    if (process.env.BUNNY_SHOTS) await page.locator('#schedule-list').screenshot({ path: join(process.env.BUNNY_SHOTS, `schedule-status-${width}-${theme}.png`) });
  });
}

test('a task whose own model did not answer shows which model ran it (LT-2), on its own status line', async ({ page, request }) => {
  await resetProfile(request);
  const ran = { ...base, id: '33333333-3333-4333-8333-333333333333', name: 'Report', enabled: true, failures: 0, lastFailed: false, lastResult: 'Ran on openai/gpt-4o-mini; openai/gpt-4o failed: credits. This task\'s own model did not answer: choose another model for it if that stays so.\nthe report', noticeSeen: true };
  await page.route('**/api/schedules', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: [ran] }) : route.continue()));
  await page.goto('/src/ui/automation.html');
  const line = page.locator('#schedule-list .tr-status');
  await expect(line).toContainText('Ran on openai/gpt-4o-mini; openai/gpt-4o failed: credits');
  const colour = (name) => page.evaluate((n) => { const probe = document.createElement('span'); probe.style.color = `var(${n})`; document.body.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; }, name);
  expect(await line.evaluate((el) => getComputedStyle(el).color)).toBe(await colour('--warn-text'));
  expect(await line.evaluate((el) => getComputedStyle(el).color)).not.toBe(await colour('--bad'));
});
