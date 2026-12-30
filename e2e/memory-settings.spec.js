import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// Models > Memory and performance (fake mode, an invented profile): the SSD switch and how a model is shared with the graphics card. SHOTS=<folder> also saves pictures.
test.beforeEach(async ({ request }) => { await resetProfile(request); await request.delete('/api/local-models'); });

const card = (page) => page.locator('#bunny-local');
const open = async (page) => {
  await page.goto('/src/ui/providers.html?embed=1');
  await card(page).getByRole('button', { name: 'Set up', exact: true }).click();
  await card(page).getByRole('button', { name: 'Set up Bunny local', exact: true }).click();
  await expect(card(page).locator('.lm-model').first()).toBeVisible({ timeout: 10000 });
};
const group = (page) => card(page).getByRole('radiogroup', { name: 'Share a model with the graphics card' });
const ssd = (page) => card(page).getByLabel('Use the SSD too (experimental)');
const saved = async (request) => (await (await request.get('/api/local-models')).json()).runtime;
const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  for (const theme of ['light', 'dark']) for (const width of [1360, 360]) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await card(page).locator('.lm-takes').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}-${width}.png`, fullPage: true });
  }
};

test('defaults: SSD off, Automatic; each choice saves and says it takes effect at the next start', async ({ page, request }) => {
  await open(page);
  await expect(ssd(page)).not.toBeChecked();
  await expect(group(page).getByRole('radio', { name: /Automatic/ })).toBeChecked();
  await expect(card(page)).toContainText('Takes effect the next time a model starts.');
  await expect(card(page).locator('.lm-ssd-note')).toHaveCount(0);
  expect(await card(page).innerText()).not.toMatch(/\b(null|undefined)\b/);
  await shot(page, 'a-defaults');
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // at 360 the idle choice sits under its words, so no word is broken
  const words = await card(page).getByText('Frees memory when you stop chatting').boundingBox();
  expect((await card(page).getByLabel('Stop after idle').boundingBox()).y).toBeGreaterThanOrEqual(words.y + words.height);
  await expect(card(page)).toContainText('Models that need the SSD answer without tools.');
  await group(page).getByRole('radio', { name: /Experts in memory/ }).check();
  await expect.poll(async () => (await saved(request)).modelShare).toBe('experts');
  await ssd(page).check();
  await expect.poll(async () => (await saved(request)).ssd.on).toBe(true);
  await expect(card(page).locator('.lm-ssd-note')).toContainText('needs an SSD');
  await expect(group(page).getByRole('radio', { name: /Experts in memory/ })).toBeChecked();
  await shot(page, 'b-experts-ssd');
});

test('no graphics card: the choices show, Automatic ticked and none can be pressed', async ({ page }) => {
  await page.route(/\/api\/local-models$/, async (route) => {
    const real = await (await route.fetch()).json();
    if (real.runtime) { real.runtime.backend = 'cpu'; real.pc.vram = null; real.pc.freeVram = null; real.pc.gpuName = null; }
    await route.fulfill({ json: real });
  });
  await open(page);
  await expect(group(page)).toContainText('Needs a separate graphics card.');
  await expect(group(page).getByRole('radio', { name: /Automatic/ })).toBeChecked();
  for (const radio of await group(page).getByRole('radio').all()) await expect(radio).toBeDisabled();
  await shot(page, 'c-no-card');
});
