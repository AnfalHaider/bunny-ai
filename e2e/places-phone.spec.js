import { test, expect } from '@playwright/test';
import { resetProfile, connectAndChat } from './helpers.js';

// Design's before-release list: the phone bar on the Places pages (marked entry, 44px way back, nothing covered), and the composer's folder chip whole beside an open Workbench.
// Pictures only when BUNNY_SHOTS_DIR is set.
const SHOTS = process.env.BUNNY_SHOTS_DIR;
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' }); };
const PAGES = [['projects', 'more'], ['automation', 'more'], ['customize', 'more'], ['providers', 'more'], ['artifacts', 'artifacts']];

for (const [name, width, height] of [['360', 360, 780], ['landscape', 740, 360]]) {
  test(`${name}: every Places page has the phone bar with its entry marked, a 44px way back, and nothing under the bar`, async ({ page, request }) => {
    await resetProfile(request);
    await page.setViewportSize({ width, height });
    for (const [file, mark] of PAGES) {
      await page.goto(`/src/ui/${file}.html`);
      const bar = page.locator('#phone-places');
      await expect(bar, file).toBeVisible();
      await expect(bar.locator('[aria-current="page"]'), file).toHaveAttribute('data-place', mark);
      const back = await page.getByRole('link', { name: /Back to chat/ }).boundingBox();
      expect(back.height, `${file}: way back`).toBeGreaterThanOrEqual(44);
      expect(back.y, `${file}: at the top`).toBeLessThan(height / 3);
      await page.waitForLoadState('networkidle'); // lists that arrive later make the page longer
      await expect.poll(() => page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); return Math.max(...[...document.querySelector('main').children].map((el) => el.getBoundingClientRect().bottom)) - document.getElementById('phone-places').getBoundingClientRect().top; }), { message: `${file}: last row above the bar` }).toBeLessThanOrEqual(1);
      await shot(page, `place-${file}-${name}`);
    }
    await page.locator('#phone-places [data-place="more"]').click();
    await page.locator('#places-menu a', { hasText: 'Tools' }).click();
    await expect(page).toHaveURL(/customize\.html/);
    await page.goBack();
    await expect(page).toHaveURL(/artifacts\.html/);
    await page.locator('#phone-places [data-place="chats"]').click();
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  });
}

for (const [name, width, height] of [['360', 360, 780], ['landscape', 740, 360]]) {
  test(`${name}: on the Artifacts page the Select bar and the Undo message stand above the phone bar`, async ({ page, request }) => {
    await resetProfile(request);
    for (let i = 1; i <= 12; i += 1) await request.post('/api/artifacts', { data: { title: `Allotment note ${i}`, content: 'sow the beans', kind: 'markdown' } });
    await page.setViewportSize({ width, height });
    await page.goto('/src/ui/artifacts.html');
    const barTop = () => page.locator('#phone-places').evaluate((el) => el.getBoundingClientRect().top);
    const bottom = (sel) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().bottom);
    await page.locator('#art-select').click();
    expect(await bottom('#art-bar'), 'the Select bar').toBeLessThanOrEqual(await barTop());
    await page.locator('#art-select').click();
    await page.getByRole('button', { name: 'Delete Allotment note 12' }).click();
    await expect(page.locator('.art-toast')).toBeVisible();
    expect(await bottom('.art-toast'), 'the Undo message').toBeLessThanOrEqual(await barTop());
  });
}

test('inside the app the open place marks its entry', async ({ page, request }) => {
  await resetProfile(request);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await page.locator('#phone-places [data-place="more"]').click();
  await page.locator('#places-menu button', { hasText: 'Models' }).click();
  await expect(page.locator('#phone-places [aria-current="page"]')).toHaveAttribute('data-place', 'more');
  await shot(page, 'place-in-app-models-360');
});

for (const width of [1400, 1100]) {
  test(`${width} with the Workbench open: the folder chip shows its icon whole, nothing clipped beside it`, async ({ page, request }) => {
    await resetProfile(request);
    await connectAndChat(page, 'folder chip');
    await page.setViewportSize({ width, height: 900 });
    await page.locator('#rail-toggle').click();
    await expect(page.locator('#wb-tabs')).toBeVisible();
    const chip = await page.locator('#folder-chip').evaluate((el) => {
      const box = el.getBoundingClientRect(), icon = el.querySelector('svg').getBoundingClientRect(), text = el.querySelector('#folder-text');
      const style = getComputedStyle(text);
      return { width: box.width, iconInside: icon.left >= box.left && icon.right <= box.right && icon.width >= 14, textShown: style.position !== 'absolute', textWidth: text.getBoundingClientRect().width, ellipsis: style.textOverflow };
    });
    expect(chip.iconInside, 'icon whole').toBe(true);
    if (chip.textShown) { expect(chip.textWidth, 'a readable part of the name').toBeGreaterThanOrEqual(30); expect(chip.ellipsis).toBe('ellipsis'); }
    await shot(page, `composer-workbench-${width}`);
  });
}

for (const width of [1030, 1100, 1280, 1400]) {
  test(`${width} with the Workbench open: nothing in the top bar overlaps, with a long title and folder name`, async ({ page, request }) => {
    await resetProfile(request);
    await connectAndChat(page, 'top bar');
    await page.setViewportSize({ width, height: 800 });
    await page.locator('#rail-toggle').click();
    await expect(page.locator('#wb-tabs')).toBeVisible();
    const boxes = await page.evaluate(() => {
      const title = document.getElementById('chat-title'), where = document.getElementById('chat-where');
      title.textContent = 'A very long chat title about the allotment seed order for next spring';
      where.textContent = 'a-very-long-project-folder-name-indeed'; where.hidden = false;
      return [...document.querySelectorAll('#chat-title, #chat-where, #context, #rail-toggle')].filter((el) => el.getClientRects().length).map((el) => { const r = el.getBoundingClientRect(); return { id: el.id, left: r.left, right: r.right }; });
    });
    for (let i = 1; i < boxes.length; i += 1) expect(boxes[i].left, `${boxes[i].id} starts after ${boxes[i - 1].id}`).toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5);
    const title = boxes.find((b) => b.id === 'chat-title');
    expect(title.right - title.left, 'a readable part of the title').toBeGreaterThanOrEqual(50);
    await shot(page, `topbar-workbench-${width}`);
  });
}

test('the Workbench Context bar is empty at 0% and when nothing is known yet', async ({ page, request }) => {
  await resetProfile(request);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/');
  await page.locator('#rail-toggle').click();
  await expect(page.locator('#wb-tabs')).toBeVisible();
  const fill = () => page.locator('#rail-context-fill').evaluate((el) => el.getBoundingClientRect().width);
  await expect(page.locator('#rail-context-text')).toHaveText('0%');
  await expect.poll(fill, 'a new chat: empty').toBe(0);
  const long = await (await request.post('/api/sessions', { data: { title: 'A long chat', messages: [{ role: 'user', content: 'allotment seeds '.repeat(5000) }] } })).json();
  await page.goto(`/?s=${long.id}`);
  await expect(page.locator('#rail-context-text')).not.toHaveText('0%');
  await expect(page.locator('#rail-context-fill').locator('..'), 'the Workbench stays open across the load').toBeVisible();
  const pct = Number.parseInt(await page.locator('#rail-context-text').textContent(), 10);
  const share = () => page.locator('#rail-context-fill').evaluate((el) => 100 * el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width);
  await expect.poll(async () => Math.abs(await share() - pct), 'a chat with a value shows that value').toBeLessThan(3);
  await page.locator('#new-chat').click();
  await expect(page.locator('#rail-context-text')).toHaveText('0%');
  await expect.poll(fill, 'the next new chat does not keep it').toBe(0);
});
