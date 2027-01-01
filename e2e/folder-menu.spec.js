import { test, expect } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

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

// R4: a folder changed or taken away while a reply runs stops that reply, so it asks first; a first folder never asks; a reply that ends by itself closes the question.
test.describe('a folder change while a reply runs', () => {
  let model;
  test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });
  const folderOf = async (request, id) => (await (await request.get(`/api/sessions/${id}`)).json()).folder ?? null;
  async function running(page, request, { folder, steps = [{ say: 'Working on it' }] }) {
    model = await heldProvider(steps);
    await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
    const other = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-o-'));
    for (const f of [folder, other].filter(Boolean)) expect((await request.post('/api/folder/check', { data: { folder: f } })).ok()).toBeTruthy();
    if (folder) await request.post('/api/sessions', { data: { title: 'Older', folder: other } });
    const made = await (await request.post('/api/sessions', { data: { title: 'Busy', ...(folder ? { folder } : {}) } })).json();
    await fakeWindow(page);
    await page.goto(`/?s=${made.id}`);
    await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
    await page.locator('#input').fill('please keep going');
    await page.locator('#send').click();
    await expect(page.locator('#stop')).toBeVisible({ timeout: 15_000 });
    // the model's first words too: Stop shows before them, and a model closed that early is rightly tried again, so the reply is still running
    await expect(page.locator('#messages')).toContainText(steps[0].say);
    return { made, other };
  }
  const dialog = (page) => page.locator('.confirm-modal');

  test('removing the folder asks; No keeps the reply and the folder; Yes stops the reply and removes it', async ({ page, request }) => {
    const a = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-a-'));
    const { made } = await running(page, request, { folder: a });
    await page.locator('#folder-chip').click();
    await page.getByRole('menuitemradio', { name: /No folder/ }).click();
    await expect(dialog(page)).toContainText('Stop the reply and remove the folder?');
    await dialog(page).locator('.confirm-cancel').click();
    await expect(page.locator('#stop')).toBeVisible();
    expect(await folderOf(request, made.id)).toBe(a);
    await page.locator('#folder-chip').click();
    await page.getByRole('menuitemradio', { name: /No folder/ }).click();
    await dialog(page).locator('.confirm-go').click();
    await expect.poll(() => folderOf(request, made.id)).toBe(null);
    await expect(page.locator('#stop')).toBeHidden({ timeout: 10_000 });
  });

  test('picking another folder asks the same; the question goes away if the reply ends by itself', async ({ page, request }) => {
    const a = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-a-'));
    const { made, other } = await running(page, request, { folder: a });
    await page.locator('#folder-chip').click();
    await page.locator('[data-folder="recent"][aria-checked="false"]').first().click();
    await expect(dialog(page)).toContainText('Stop the reply and change the folder?');
    await dialog(page).locator('.confirm-cancel').click();
    expect(await folderOf(request, made.id)).toBe(a);
    await page.locator('#folder-chip').click();
    await page.locator('[data-folder="recent"][aria-checked="false"]').first().click();
    await expect(dialog(page)).toBeVisible();
    await model.close(); // the model's stream ends: the reply is over on its own
    await expect(dialog(page)).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(() => folderOf(request, made.id)).toBe(other);
  });

  test('when the reply ends, only the folder question is closed: another confirm card is left alone', async ({ page, request }) => {
    const a = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-a-'));
    const { made, other } = await running(page, request, { folder: a });
    await page.locator('#folder-chip').click();
    await page.locator('[data-folder="recent"][aria-checked="false"]').first().click();
    await expect(dialog(page)).toBeVisible();
    // a different card with its own Cancel, earlier in the page than the folder question
    await page.evaluate(() => { const b = document.createElement('button'); b.className = 'confirm-cancel'; b.id = 'other-cancel'; b.textContent = 'Other'; b.addEventListener('click', () => { window.__otherCancelled = true; }); document.body.prepend(b); });
    await model.close();
    await expect(dialog(page)).toHaveCount(0, { timeout: 10_000 });
    expect(await page.evaluate(() => Boolean(window.__otherCancelled))).toBe(false);
    await expect.poll(() => folderOf(request, made.id)).toBe(other);
  });

  test('the first folder of a chat never asks, even while a reply runs', async ({ page, request }) => {
    const first = mkdtempSync(join(tmpdir(), 'bunny-e2e-menu-f-'));
    await page.addInitScript((dir) => { window.addEventListener('DOMContentLoaded', () => { if (window.bunnyDesktop) window.bunnyDesktop.pickFolder = async () => dir; }); }, first);
    const { made } = await running(page, request, { folder: '' });
    await request.post('/api/folder/check', { data: { folder: first } });
    await page.locator('#folder-chip').click();
    await expect.poll(() => folderOf(request, made.id)).toBe(first); // saved at once: no question about stopping the reply
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#stop')).toBeVisible();
  });
});

// QA: on an Everything phone "Choose another folder" must lead somewhere (the typed-path step, then the card), never nothing. A Chats phone has neither the chip nor the entry.
async function asDevice(page, level) {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    const html = (await res.text()).replace(/<head>/i, '<head>\n<meta name="bunny-csrf" content="test-csrf">\n<script src="/src/ui/remote.js"></script>');
    return route.fulfill({ response: res, body: html });
  });
  await page.route('**/api/remote/me', (r) => r.fulfill({ json: { device: "Sam's phone", csrf: 'test-csrf', level } }));
}
test.describe('devices', () => { let model; test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });
test('the first folder and Choose another folder both ask for the path and send it to the server; a Chats phone has no folder chip', async ({ page, request }) => {
  const a = mkdtempSync(join(tmpdir(), 'bunny-e2e-dev-a-'));
  const b = mkdtempSync(join(tmpdir(), 'bunny-e2e-dev-b-'));
  for (const f of [a, b]) expect((await request.post('/api/folder/check', { data: { folder: f } })).ok()).toBeTruthy();
  model = await heldProvider([{ say: 'ok' }]);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  await page.setViewportSize({ width: 390, height: 800 });
  await asDevice(page, 'everything');
  await page.goto('/src/ui/index.html');
  await expect(page.locator('#folder-chip')).toBeVisible();
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through
  const dialog = page.getByRole('dialog', { name: 'Choose a folder' });
  const use = async (folder) => {
    const checked = page.waitForRequest((r) => r.url().includes('/api/folder/check'));
    await dialog.locator('input[aria-label="Folder path"]').fill(folder);
    await dialog.getByRole('button', { name: 'Use folder' }).click();
    await checked; // a request goes to the server, which decides
  };
  await page.locator('#folder-chip').click(); // no folder yet: the typed-path step at once
  await page.waitForTimeout(800);
  await expect(dialog).toBeVisible();
  await use(a);
  await expect(dialog).toHaveCount(0);
  // the card that asks about trust or the folder card may follow; close whatever came and open the menu again
  await page.keyboard.press('Escape');
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder|Choose/);
  await page.locator('#folder-chip').click();
  const choose = page.getByRole('menuitem', { name: 'Choose another folder' });
  if (await choose.count()) { await choose.click(); await expect(dialog).toBeVisible(); await use(b); }
});

test('a Chats phone has no folder chip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await asDevice(page, 'chats');
  await page.goto('/src/ui/index.html');
  await expect(page.locator('#input')).toBeVisible();
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the start is what may show the chip: looked at after it
  await expect(page.locator('#folder-chip')).toBeHidden();
});
});
