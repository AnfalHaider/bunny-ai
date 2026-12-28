import { test, expect } from '@playwright/test';
import { resetProfile, connectAndChat } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// The ring for the chat's space on the model chip (from the same number as the Overview's meter, with a readable label, none on an empty chat), and "Free up space" beside
// "Space in this chat" in the Overview (off with no chat and while a reply runs; the result is said next to it). Invented profile and invented model stand-ins only.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function openOverview(page, phone) {
  if (phone) { await page.locator('#more-button').click(); await page.getByRole('menuitem', { name: 'Workbench' }).click(); } else await page.locator('#rail-toggle').click();
  await page.locator('.wb-tab[data-view="overview"]').click();
}

for (const [name, width, height] of [['1400', 1400, 900], ['360', 360, 780]]) {
  const phone = width < 640;
  test(`${name}: after a reply the model chip has a ring with the chat's space as its label, and Free up space says what it did`, async ({ page, request }) => {
    await resetProfile(request);
    await page.setViewportSize({ width, height });
    await connectAndChat(page, 'a short question');
    const ring = page.locator('#picker-button #space-ring');
    await expect(ring).toBeVisible();
    const label = await ring.getAttribute('aria-label');
    expect(label).toMatch(/^\d+% of this chat's space used$/);
    await openOverview(page, phone);
    const pct = (await page.locator('#rail-context-text').innerText()).trim();
    expect(`${label?.split('%')[0]}%`, 'the ring and the Overview show the same number').toBe(pct);
    await expect(page.locator('#free-space')).toBeEnabled();
    await page.locator('#free-space').click();
    await expect(page.locator('#free-space-said')).toContainText(/Freed space|Could not free space/, { timeout: 15_000 });
    await expect(page.locator('#free-space-said')).toContainText('Freed space');
  });

  test(`${name}: an empty chat has no ring and Free up space is off; while a reply runs it stays off`, async ({ page, request }) => {
    await resetProfile(request);
    model = await heldProvider([{ say: 'Working on it' }]);
    await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
    const made = await (await request.post('/api/sessions', { data: { title: 'an empty chat' } })).json();
    await page.setViewportSize({ width, height });
    await page.goto(`/?s=${made.id}`);
    await expect(page.locator('#picker-button')).toBeVisible();
    await expect(page.locator('#space-ring')).toHaveCount(0);
    await expect(page.locator('#free-space')).toBeDisabled(); // no messages yet: nothing to free (the button is in the Overview, whether or not it is open)
    await page.locator('#input').fill('hello there');
    await page.locator('#send').click();
    await expect(page.locator('#stop')).toBeVisible();
    await expect(page.locator('#free-space')).toBeDisabled();
    await page.locator('#stop').click();
    await expect(page.locator('#send')).toBeVisible();
    await expect(page.locator('#free-space')).toBeEnabled();
  });

  test(`${name}: what Free up space said stays with its chat`, async ({ page, request }) => {
    await resetProfile(request);
    await page.setViewportSize({ width, height });
    await connectAndChat(page, 'a short question');
    await openOverview(page, phone);
    await page.locator('#free-space').click();
    await expect(page.locator('#free-space-said')).toContainText('Freed space', { timeout: 15_000 });
    const other = await (await request.post('/api/sessions', { data: { title: 'another chat' } })).json();
    await page.goto(`/?s=${other.id}`);
    await expect(page.locator('#free-space-said')).toHaveText('');
  });
}
