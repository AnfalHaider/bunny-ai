/** "This reply was interrupted": one card for a reply that broke off or was cut by a close. Seeded, invented chats. */
import { test, expect } from '@playwright/test';

const at = new Date().toISOString();
const user = (content) => ({ role: 'user', content, at });
const step = (tool, more = {}) => ({ role: 'assistant', kind: 'tool_call', tool, status: 'done', content: '', at, ...more });
const partial = (content) => ({ role: 'assistant', kind: 'partial', content, cut: true, at });
const note = (content, more = {}) => ({ role: 'assistant', kind: 'error', content, at, ...more });

async function seeded(page, request, messages) {
  const made = await (await request.post('/api/sessions', { data: { title: 'cut', messages } })).json();
  await page.goto(`/?s=${made.id}`);
  await page.locator('.msg').first().waitFor();
  return made.id;
}

test('a dropped connection is one card, with what went wrong inside it and no tag', async ({ page, request }) => {
  await seeded(page, request, [user('go'), step('Read src/a.js'), step('Edit src/a.js'), partial('Next I will'), note('model-x could not finish: fetch failed: terminated')]);
  const card = page.locator('.stopped-report');
  await expect(card).toHaveCount(1);
  await expect(card.locator('h4')).toHaveText('This reply was interrupted');
  await expect(card).toContainText('The connection dropped after two steps. What was done is kept.');
  await expect(card.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await expect(card.locator('.why .tool-group-summary')).toHaveText('What went wrong: fetch failed: terminated');
  await card.locator('.why .tool-group-line').click();
  await expect(card.getByRole('button', { name: 'Choose another model' })).toBeVisible();
  await expect(page.locator('.error-note')).toHaveCount(0);
  await expect(page.locator('.msg .meta .tag')).toHaveCount(0);
});

test('a model that stops for no known cause says it broke off', async ({ page, request }) => {
  await seeded(page, request, [user('go'), step('Read src/a.js'), note('model-x could not finish: The provider answered 500')]);
  await expect(page.locator('.stopped-report')).toContainText('The reply broke off after one step. What was done is kept.');
});

test('after a close, a step that may not have finished is chosen before Continue', async ({ page, request }) => {
  const id = await seeded(page, request, [user('go'), step('Read plan.md'),
    step('Send an email to Sam', { status: 'failed', unfinished: 'Send an email to Sam', sig: 'abc' }),
    note('Bunny was closed before this reply was finished.', { closed: true })]);
  const card = page.locator('.stopped-report');
  await expect(card).toContainText('Bunny closed unexpectedly after one step. What was done is kept.');
  await expect(card.locator('.unknown-title')).toHaveText('One step may not have finished');
  await expect(card.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await expect(card).toContainText('Choose above first.');
  await card.getByRole('button', { name: 'It was done' }).click();
  await expect(card.locator('.stopped-then')).toContainText('you said it was done');
  await expect(card.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await page.reload();
  await expect(page.locator('.stopped-report .stopped-then')).toContainText('Send an email to Sam');
  const saved = (await (await request.get(`/api/sessions/${id}`)).json()).messages.find((m) => m.unfinished);
  expect(saved.answered).toBe('done');
});
