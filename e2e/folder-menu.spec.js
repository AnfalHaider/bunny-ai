import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';

// R3: the folder menu: "No folder", earlier folders (Bunny's window only), Choose another folder, Folder settings.
test.beforeEach(async ({ request }) => { await resetProfile(request); });

const fakeWindow = (page) => page.addInitScript(() => {
  window.bunnyDesktop = {
    pickFiles: async () => ({ ok: true, files: [] }),
    pickFolder: async () => null,
    // the real bridge asks the main process, which asks the server with the window's own secret; here the page asks the same route
    pickRecentFolder: async (ref) => {
      const list = await (await fetch('/api/folders/recent')).json();
      const hit = list.folders.find((f) => f.ref === ref);
      return hit ? { ok: true, folder: hit.folder } : { ok: false, reason: 'That folder is no longer in the list.' };
    },
  };
});

test('the window offers earlier folders and No folder; a pick goes through the same card; No folder takes the folder away', async ({ page, request }) => {
  const a = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-a-'));
  const b = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-b-'));
  for (const folder of [a, b]) expect((await request.post('/api/folder/check', { data: { folder } })).ok()).toBeTruthy();
  await request.post('/api/sessions', { data: { title: 'Older', folder: a } });
  const made = await (await request.post('/api/sessions', { data: { title: 'Newer', folder: b } })).json();
  await fakeWindow(page);
  await page.goto(`/?s=${made.id}`);
  await expect(page.locator('#folder-chip')).toBeVisible();
  await expect(page.locator('#chat-where')).toContainText(b.split(/[\\/]/).pop()); // the top bar names the folder beside the title
  await page.locator('#folder-chip').click();
  const menu = page.getByRole('menu', { name: 'Folder' });
  await expect(menu.getByRole('menuitemradio', { name: /No folder/ })).toHaveAttribute('aria-checked', 'false');
  const names = await menu.getByRole('menuitemradio').allTextContents();
  expect(names.length).toBe(3); // No folder and the two earlier folders
  await expect(menu.getByRole('menuitem', { name: 'Choose another folder' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Folder settings…' })).toBeVisible();
  // an earlier folder is a pick like any other (the same checks and card; this folder needs none)
  await menu.locator('[data-folder="recent"][aria-checked="false"]').first().click();
  await expect.poll(async () => (await (await request.get(`/api/sessions/${made.id}`)).json()).folder).toBe(a); // nothing wide or untrusted here, so no card: it is saved
  // No folder: the server takes the folder and the tools away from this chat
  await page.locator('#folder-chip').click();
  await page.getByRole('menuitemradio', { name: /No folder/ }).click();
  await expect.poll(async () => (await (await request.get(`/api/sessions/${made.id}`)).json()).folder ?? null).toBe(null);
  expect((await (await request.get(`/api/sessions/${made.id}`)).json()).workMode).toBe('chat');
});

test('in a browser tab there is no list and no earlier folder name: the chip goes straight to the chooser', async ({ page, request }) => {
  const a = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-c-'));
  expect((await request.post('/api/folder/check', { data: { folder: a } })).ok()).toBeTruthy();
  await request.post('/api/sessions', { data: { title: 'Older', folder: a } });
  await page.goto('/');
  await page.waitForSelector('#attach');
  await page.locator('#folder-chip').click();
  await expect(page.getByRole('menu', { name: 'Folder' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Choose a folder' })).toBeVisible();
});
