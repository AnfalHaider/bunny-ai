import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// 0.1.21 L2 item 5: the page follows new content (steps, cards, the working bunny, text) while the reader is at the bottom, and never drags a reader who scrolled up back down.
test.beforeEach(async ({ request }) => { await resetProfile(request); });

const grow = (page, px) => page.evaluate((h) => { const d = document.createElement('div'); d.className = 'msg assistant'; d.style.height = `${h}px`; document.getElementById('messages').append(d); }, px);
const where = (page) => page.evaluate(() => { const t = document.querySelector('.thread'); return { top: t.scrollTop, gap: t.scrollHeight - t.scrollTop - t.clientHeight, max: t.scrollHeight - t.clientHeight }; });

test('the thread follows new content while at the bottom, and stays put once the reader scrolled up', async ({ page }) => {
  await page.goto('/');
  await grow(page, 1500);
  await expect.poll(async () => (await where(page)).gap).toBeLessThan(5);
  await grow(page, 1500);
  await expect.poll(async () => (await where(page)).gap, 'followed the new content').toBeLessThan(5);
  // the reader scrolls up: nothing drags them down
  await page.evaluate(() => { document.querySelector('.thread').scrollTop = 100; });
  await page.waitForTimeout(150);
  await grow(page, 1500);
  await page.waitForTimeout(300);
  expect((await where(page)).top).toBeLessThan(300);
  // back at the bottom: following again
  await page.evaluate(() => { const t = document.querySelector('.thread'); t.scrollTop = t.scrollHeight; });
  await page.waitForTimeout(150);
  await grow(page, 1500);
  await expect.poll(async () => (await where(page)).gap).toBeLessThan(5);
});
