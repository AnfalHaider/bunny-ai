import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// "Export" in the chat's row menu and the palette opens one window with Markdown, JSON and PDF.
test('Export offers Markdown, JSON and PDF; JSON and Markdown download a file', async ({ page, request }) => {
  await resetProfile(request);
  const made = await (await request.post('/api/sessions', { data: { title: 'to export' } })).json();
  await page.goto(`/?s=${made.id}`);
  await page.getByRole('button', { name: 'Chat options' }).click(); await page.getByRole('menuitem', { name: 'Export' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export this chat' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('button[data-format]')).toHaveText(['Markdown', 'JSON', 'PDF']);
  const [json] = await Promise.all([page.waitForEvent('download'), dialog.locator('[data-format="json"]').click()]);
  expect(json.suggestedFilename()).toMatch(/\.json$/);
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Chat options' }).click(); await page.getByRole('menuitem', { name: 'Export' }).click();
  const [md] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Export this chat' }).locator('[data-format="markdown"]').click()]);
  expect(md.suggestedFilename()).toMatch(/\.md$/);
  await page.getByRole('button', { name: 'Chat options' }).click(); await page.getByRole('menuitem', { name: 'Export' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Export this chat' })).toBeHidden();
});
