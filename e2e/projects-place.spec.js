// R6: the Projects page makes, edits and deletes a project with the same form the sidebar uses.
import { test, expect } from '@playwright/test';

test('a project is made, opened, saved and deleted from the Projects page', async ({ page }) => {
  await page.goto('/src/ui/projects.html');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.locator('#new-name').fill('Invented shop');
  await page.locator('#new-instructions').fill('Write in plain English.');
  await expect(page.locator('#project-dialog')).toContainText('go to the provider of the model each chat uses');
  await page.getByRole('button', { name: 'Create' }).click();
  const form = page.locator('#project-form-host .project-form');
  await expect(form.getByLabel('Project instructions')).toHaveValue('Write in plain English.');
  await expect(form).toContainText('Project memory');
  await form.getByLabel('Project name').fill('Invented shop two');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#projects-said')).toHaveText('Project saved');
  // saving keeps the project open, under its new name; the list has it too
  await expect(page.locator('#project-name')).toHaveText('Invented shop two');
  await page.locator('#all-projects').click();
  await page.getByRole('button', { name: 'Open Invented shop two' }).click();
  await form.getByRole('button', { name: 'Delete project' }).click();
  await page.locator('.confirm-modal .confirm-go').click();
  await expect(page.locator('#projects-said')).toHaveText('Deleted the project "Invented shop two"');
  await expect(page.getByRole('button', { name: 'Open Invented shop two' })).toHaveCount(0);
});
