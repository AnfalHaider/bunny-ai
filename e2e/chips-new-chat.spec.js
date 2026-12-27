import { test, expect } from '@playwright/test';
import { resetProfile, connectAndChat } from './helpers.js';

// The suggested-question chips (Settings → Prompt suggestions) belong to the chat they were made for: a New chat, or another chat, does not show them.
test.beforeEach(async ({ request }) => { await resetProfile(request); await request.put('/api/settings', { data: { promptSuggestions: true } }); });
test.afterEach(async ({ request }) => { await request.put('/api/settings', { data: { promptSuggestions: false } }); });

test('New chat does not show the last chat\'s suggested questions', async ({ page }) => {
  await connectAndChat(page, 'tell me about rabbits');
  const chips = page.locator('#prompt-suggestions .prompt-suggestion');
  await expect(chips.first()).toBeVisible({ timeout: 15_000 });
  await page.locator('#new-chat').click();
  await expect(page.locator('#greeting')).toBeVisible(); // the new chat screen shows the greeting; the old generic title under it is hidden since R1
  await expect(chips).toHaveCount(0);
  await expect(page.locator('#prompt-suggestions')).toBeHidden();
});
