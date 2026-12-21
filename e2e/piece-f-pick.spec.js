import { test, expect } from '@playwright/test';
import { resetProfile, connectAnthropic } from './helpers.js';

// v0.1.20 piece F (R1): a model picked by hand is the model that answers, even with the Job on Auto and a coding request,
// also after the chat is opened again; and the reply names the model that answered. Invented profile, fake upstream.
test('a picked model answers a Code job with Job on Auto, again after reopening, and the reply names it', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  await connectAnthropic(page);
  await page.goto('/');
  const sent = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/sessions\/[^/]+\/messages$/.test(r.url())) sent.push(JSON.parse(r.postData() ?? '{}')); });

  await page.locator('#picker-button').click();
  const options = page.locator('.picker-panel [role="option"][data-model]:not([data-section])');
  await expect(options.first()).toBeVisible();
  const pick = options.last(); // not the one Auto ranks first for a coding request
  const modelId = await pick.getAttribute('data-model');
  await pick.click();
  await expect(page.locator('#picker-button')).not.toHaveClass(/is-auto/);

  const ask = async (text) => {
    const before = sent.length;
    await page.locator('#input').fill(text);
    await page.locator('#send').click();
    await expect.poll(() => sent.length, { timeout: 15_000 }).toBeGreaterThan(before);
    await expect(page.locator('#stop')).toBeHidden({ timeout: 25_000 });
  };
  await ask('Write a function in code that sorts a list of numbers.');
  expect(sent.at(-1).model).toBe(modelId);
  expect(sent.at(-1).auto).toBe(false);
  await expect(page.locator('.msg.assistant .msg-meta').last()).toContainText(/\(Anthropic/);

  // the chat is opened again, with Auto switched on as it would be from another chat (the saved Auto flag)
  await page.evaluate(() => localStorage.setItem('bunny.modelAuto', '1'));
  await page.reload();
  await expect(page.locator('.msg.assistant')).toHaveCount(1);
  await ask('Now write a second function in code that reverses a string.');
  expect(sent.at(-1).model).toBe(modelId);
  expect(sent.at(-1).auto).toBe(false);
  await expect(page.locator('.msg.assistant .msg-meta').last()).toContainText(/\(Anthropic/);
});
