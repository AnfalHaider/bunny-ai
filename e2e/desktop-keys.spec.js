import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// Ctrl+N, Ctrl+J and Ctrl+B belong to the desktop app. The desktop app is told apart by its preload bridge (window.bunnyDesktop); a browser tab has none.
const asDesktop = (page) => page.addInitScript(() => { window.bunnyDesktop = {}; });
const settle = (page) => page.waitForSelector('#new-chat');

test('in the desktop app Ctrl+N starts a chat, Ctrl+J opens the Workbench, Ctrl+B hides the sidebar, and the list shows them', async ({ page, request }) => {
  await resetProfile(request);
  await asDesktop(page);
  await page.goto('/');
  await settle(page);
  await expect(page.locator('#sidebar-collapse')).toHaveAttribute('title', /Ctrl\+B/);
  await page.keyboard.press('Control+j');
  await expect(page.locator('.app')).toHaveClass(/has-pane/);
  await page.keyboard.press('Control+j');
  await expect(page.locator('.app')).not.toHaveClass(/has-pane/);
  await page.keyboard.press('Control+b');
  await expect(page.locator('.app')).toHaveClass(/sidebar-collapsed/);
  await page.keyboard.press('Control+b');
  await expect(page.locator('.app')).not.toHaveClass(/sidebar-collapsed/);
  // typing in the message box is not disturbed
  await page.locator('#input').click();
  await page.keyboard.type('hello');
  await expect(page.locator('#input')).toHaveValue('hello');
  await page.keyboard.press('Control+n');
  await expect(page.locator('#input')).toHaveValue('hello'); // the draft stays with the new chat; the keys typed above were not eaten
  const made = await (await request.post('/api/sessions', { data: { title: 'an old chat' } })).json();
  await page.goto(`/?s=${made.id}`);
  await settle(page);
  expect(page.url()).toContain(`s=${made.id}`);
  await page.keyboard.press('Control+n');
  await expect.poll(() => page.url()).not.toContain('s=');
  // not while a dialog is open
  await page.keyboard.press('Control+/');
  const keys = page.locator('#shortcuts-backdrop');
  await expect(keys).toContainText('Ctrl+N');
  await expect(keys).toContainText('Ctrl+J');
  await expect(keys).toContainText('Ctrl+B');
  await page.keyboard.press('Control+j');
  await expect(page.locator('.app')).not.toHaveClass(/has-pane/); // not while a dialog is open
});

test('in a browser tab the three keys do nothing and are not shown', async ({ page, request }) => {
  await resetProfile(request);
  await page.goto('/');
  await settle(page);
  await expect(page.locator('#sidebar-collapse')).not.toHaveAttribute('title', /Ctrl\+B/);
  await page.keyboard.press('Control+b');
  await expect(page.locator('.app')).not.toHaveClass(/sidebar-collapsed/);
  await page.keyboard.press('Control+j');
  await expect(page.locator('.app')).not.toHaveClass(/has-pane/);
  await page.locator('#input').click();
  await page.keyboard.type('keep me');
  await page.keyboard.press('Control+n');
  await expect(page.locator('#input')).toHaveValue('keep me');
  await page.keyboard.press('Control+/');
  const keys = page.locator('#shortcuts-backdrop');
  await expect(keys).toContainText('Ctrl+K');
  await expect(keys).not.toContainText('Ctrl+N');
  await expect(keys).not.toContainText('Ctrl+J');
  await expect(keys).not.toContainText('Ctrl+B');
});
