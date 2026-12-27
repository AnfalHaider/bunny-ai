import { test, expect } from '@playwright/test';

import { resetProfile, connectAnthropic, pickFirstModel } from './helpers.js';

// The automation screen: memory, MCP servers, schedules, hooks and skills.

test.beforeEach(async ({ request }) => {
  await resetProfile(request);
});

test('a memory can be written and switched off', async ({ page }) => {
  await page.goto('/src/ui/settings.html?embed=1&section=bunny'); // R7: the memory list is in Settings, Memory

  await page.locator('#memory-text').fill('I prefer short answers');
  await page.getByRole('button', { name: 'Add a memory' }).click();

  await expect(page.locator('#memory-list')).toContainText('I prefer short answers');
  const toggle = page.locator('#memory-list .switch input[type="checkbox"]');
  await expect(toggle).toBeChecked();

  // Switching it off keeps the memory but stops offering it.
  await toggle.click();
  await expect(page.locator('#memory-list .switch input[type="checkbox"]')).not.toBeChecked();
  await expect(page.locator('#memory-list')).toContainText('I prefer short answers');
});

// R6: connectors and skills are added in Tools; schedules and rules in Schedules, each from a "New" dialog
const openAdd = async (page, kind) => {
  await page.goto('/src/ui/customize.html');
  await page.locator('#cz-add').click();
  await page.locator(`#cz-add-menu [data-add="${kind}"]`).click();
};

test('an MCP server is added and refused when it is not an address', async ({ page }) => {
  await openAdd(page, 'connector');
  const form = page.locator('#cz-connector-form');

  await form.getByLabel('Connector name', { exact: true }).fill('files'); // the program form has a name field of its own, hidden here
  await form.getByLabel('Connector address').fill('ftp://not-an-address');
  await form.getByRole('button', { name: 'Add connector' }).click();
  await expect(form.locator('[data-err]')).toContainText(/http/i);

  await form.getByLabel('Connector address').fill('http://127.0.0.1:9/mcp');
  await form.getByRole('button', { name: 'Add connector' }).click();
  await expect(page.locator('#cz-list')).toContainText('files');
});

test('a schedule is added', async ({ page }) => {
  await page.goto('/src/ui/automation.html');
  await page.locator('#new-schedule').click();

  await page.locator('#schedule-name').fill('morning digest');
  await page.locator('#schedule-prompt').fill('summarise my day');
  await page.getByRole('button', { name: 'Add a schedule' }).click();

  await expect(page.locator('#schedule-dialog')).toBeHidden();
  await expect(page.locator('#schedule-list')).toContainText('morning digest');
  await expect(page.locator('#schedule-list')).toContainText('summarise my day');
});

test('a hook is added, and is off until it is switched on', async ({ page }) => {
  await page.goto('/src/ui/automation.html');
  await page.getByRole('button', { name: 'When something happens' }).click();
  await page.locator('#new-rule').click();
  await expect(page.locator('#hook-dialog')).toContainText('The command runs on this PC, with your Windows account.');

  await page.locator('#hook-name').fill('note');
  await page.locator('#hook-command').fill('echo hi');
  await page.getByRole('button', { name: 'Create rule' }).click();

  await expect(page.locator('#hook-list')).toContainText('note');
  // A hook that runs a command is off by default.
  await expect(page.locator('#hook-list .switch input[type="checkbox"]')).not.toBeChecked();
});

test('a skill is added and switched on', async ({ page }) => {
  await openAdd(page, 'skill');
  const form = page.locator('#cz-skill-form');

  await form.getByLabel('Skill name').fill('pirate');
  await form.getByLabel('Skill description').fill('talk like a pirate');
  await form.getByLabel('Skill instructions').fill('Answer like a pirate.');
  await form.getByRole('button', { name: 'Add skill' }).click();

  const row = page.locator('#cz-list .tr-row', { hasText: 'pirate' });
  await expect(row).toBeVisible();
  const box = row.getByRole('switch'); // Tools rows have a switch button
  await expect(box).toBeChecked(); // a skill added in Tools starts on
  await box.click();
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
});

test('the automation screen is reachable from the chat screen', async ({ page }) => {
  await page.goto('/');
  // Providers and Automation live in the Settings window, not the sidebar.
  await page.locator('#settings-open').click();
  await page.locator('#settings-nav-list [data-section="automation"]').click();
  const frame = page.frameLocator('#settings-frame');
  await expect(frame.locator('#new-schedule')).toBeVisible();
});
