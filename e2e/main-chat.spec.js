// A helper's chat says how to get back to the chat that started it; an ordinary chat and a branch do not.
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

for (const width of [1400, 360]) {
  test(`${width} px: "Back to the main chat" at the top of a helper's chat opens its parent`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 });
    await resetProfile(request);
    const main = await (await request.post('/api/sessions', { data: { title: 'Plan the orchard' } })).json();
    const helper = await (await request.post('/api/sessions', { data: { title: 'Count the trees', parentId: main.id, agent: 'helper', agentStatus: 'done' } })).json();
    const back = page.getByRole('button', { name: 'Back to the main chat' });
    await page.goto(`/src/ui/index.html?s=${main.id}`);
    await expect(page.locator('#chat-title')).toHaveText('Plan the orchard');
    await expect(back).toBeHidden();
    await page.goto(`/src/ui/index.html?s=${helper.id}`);
    await expect(back).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await back.click();
    await expect(page.locator('#chat-title')).toHaveText('Plan the orchard');
    await expect(page).toHaveURL(new RegExp(`s=${main.id}`));
    await expect(back).toBeHidden();
  });
}
