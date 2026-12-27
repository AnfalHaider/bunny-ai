import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// F5: the "+" menu. In Bunny's window (the desktop bridge is faked here) it offers files, find a file on this PC and a screenshot; in a browser tab it is the file chooser as before.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const asDesktop = (page, shot = { ok: true, data: PNG }) => page.addInitScript(({ shot: s }) => {
  window.__attached = [];
  window.bunnyDesktop = {
    pickFiles: async () => ({ ok: true, files: [] }),
    takeScreenshot: async () => s,
    attachFound: async (ref) => { window.__attached.push(ref); return { ok: true, file: { name: 'budget plan.txt', mime: 'text/plain', bytes: new Uint8Array([104, 105]) } }; },
  };
}, { shot });

test('in a browser tab the + opens the file chooser and has no menu', async ({ page, request }) => {
  await resetProfile(request);
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#attach').click();
  await chooser;
  await expect(page.locator('#plus-menu')).toHaveCount(0);
});

test('in the window the + is a menu; Take a screenshot attaches a picture chip with the one fixed line, and Remove drops it', async ({ page, request }) => {
  await resetProfile(request);
  await asDesktop(page);
  const sent = [];
  page.on('request', (r) => { if (/\/messages$/.test(r.url())) sent.push(r.url()); });
  await page.goto('/');
  await page.locator('#attach').click();
  const menu = page.getByRole('menu', { name: 'Add to the message' });
  await expect(menu.getByRole('menuitem')).toHaveText([/Files or pictures/, /Find a file on this PC/, /Take a screenshot/, /Connectors and skills/, /Commands/]);
  await menu.getByRole('menuitem', { name: /Commands/ }).click();
  await expect(page.locator('#input')).toHaveValue('/'); // Commands types / in the box: the slash list is the list of commands
  await page.locator('#attach').click();
  await menu.getByRole('menuitem', { name: /Take a screenshot/ }).click();
  const chip = page.locator('.file-chip.is-shot');
  await expect(chip).toContainText('Screenshot');
  await expect(chip.locator('img')).toBeVisible();
  await expect(page.locator('.file-notice')).toContainText(/This picture (will be sent to|stays on this PC|will be sent to the provider)/);
  await chip.getByRole('button', { name: /Remove/ }).click();
  await expect(chip).toHaveCount(0);
  await expect(page.locator('.file-notice')).toHaveCount(0);
  expect(sent, 'nothing was sent').toEqual([]);
});

test('a screenshot that fails says so in a plain sentence and attaches nothing', async ({ page, request }) => {
  await resetProfile(request);
  await asDesktop(page, { ok: false, message: 'Bunny could not take a screenshot.' });
  await page.goto('/');
  await page.locator('#attach').click();
  await page.getByRole('menuitem', { name: /Take a screenshot/ }).click();
  await expect(page.locator('#error')).toHaveText('Bunny could not take a screenshot.');
  await expect(page.locator('.file-chip')).toHaveCount(0);
});

test('Find a file: search, results with name and folder, Attach adds an ordinary chip by ref; Esc closes; nothing is sent', async ({ page, request }) => {
  await resetProfile(request);
  await asDesktop(page);
  const asked = [];
  await page.route('**/api/pcsearch/find', async (route) => {
    asked.push(route.request().postDataJSON());
    await route.fulfill({ json: { state: 'ok', results: [{ ref: 'f1-abc', name: 'budget plan.txt', folder: 'C:\\Users\\me\\Documents', modified: '2025-03-01 10:00:00', size: 22 }] } });
  });
  const sent = [];
  page.on('request', (r) => { if (/\/messages$/.test(r.url())) sent.push(r.url()); });
  await page.goto('/');
  await page.locator('#attach').click();
  await page.getByRole('menuitem', { name: /Find a file on this PC/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Find a file on this PC' });
  await dialog.getByLabel('Words in the file name or text').fill('budget');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(dialog.locator('.find-row')).toContainText('budget plan.txt');
  await expect(dialog.locator('.find-row')).toContainText('Documents');
  await expect(dialog.locator('.find-status')).toContainText('is sent to');
  expect(asked).toEqual([{ words: 'budget', incognito: false }]);
  await dialog.getByRole('button', { name: 'Attach budget plan.txt' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.file-chip')).toContainText('budget plan.txt');
  expect(await page.evaluate(() => window.__attached)).toEqual(['f1-abc']);
  expect(sent).toEqual([]);
  await page.locator('#attach').click();
  await page.getByRole('menuitem', { name: /Find a file on this PC/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Find a file on this PC' })).toBeHidden();
});

test('with Search this PC off the window shows why with Turn on, and nothing is searched until it is on', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { pcSearchEnabled: false } });
  await asDesktop(page);
  let searched = 0;
  await page.route('**/api/pcsearch/find', async (route) => { searched += 1; await route.fulfill({ json: { state: 'nothing' } }); });
  await page.goto('/');
  await page.locator('#attach').click();
  await page.getByRole('menuitem', { name: /Find a file on this PC/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Find a file on this PC' });
  await expect(dialog).toContainText('Search this PC is off');
  await expect(dialog.getByLabel('Words in the file name or text')).toBeDisabled();
  expect(searched).toBe(0);
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(dialog.getByLabel('Words in the file name or text')).toBeEnabled();
  expect((await (await request.get('/api/settings')).json()).pcSearchEnabled).toBe(true);
});
