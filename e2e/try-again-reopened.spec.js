import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';
import { randomUUID } from 'node:crypto';
import { heldProvider } from './pictures/held-provider.mjs';

// "Try again" on a failed reply in a chat opened again (a fresh page): it asks the model again, with the message the person had sent. Invented profile.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });
const user = (id, content) => ({ id, role: 'user', kind: 'text', content, at: new Date().toISOString() });

for (const [name, history] of [
  ['the only message', [user(randomUUID(), 'hello there')]],
  ['after an earlier answer', [user(randomUUID(), 'first'), { id: randomUUID(), role: 'assistant', kind: 'text', content: 'The first answer.', at: new Date().toISOString() }, user(randomUUID(), 'hello there')]],
]) {
  test(`Try again in a reopened chat asks again (${name})`, async ({ page, request }) => {
    await resetProfile(request);
    model = await heldProvider([{ final: 'The new answer.' }]);
    await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
    const made = await (await request.post('/api/sessions', { data: { title: 'again', messages: [...history, { id: randomUUID(), role: 'assistant', kind: 'error', content: 'picture-model could not finish: The provider answered 500', at: new Date().toISOString() }] } })).json();
    await page.goto(`/?s=${made.id}`);
    await page.locator('.error-note .tool-group-line').click();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.msg.assistant .body').last()).toContainText('The new answer.', { timeout: 20_000 });
    if (history.length > 1) await expect(page.locator('.msg.assistant .body').first()).toContainText('The first answer.');
  });
}

test('while it asks again, the new reply is at the end of the chat, under the message, and the earlier answer stays as it was', async ({ page, request }) => {
  await resetProfile(request);
  model = await heldProvider([{ say: 'Starting over' }]);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  const at = new Date().toISOString();
  const made = await (await request.post('/api/sessions', { data: { title: 'again', messages: [user(randomUUID(), 'first'), { id: randomUUID(), role: 'assistant', kind: 'text', content: 'The first answer.', at }, user(randomUUID(), 'hello there'), { id: randomUUID(), role: 'assistant', kind: 'error', content: 'picture-model could not finish: The provider answered 500', at }] } })).json();
  await page.goto(`/?s=${made.id}`);
  await page.locator('.error-note .tool-group-line').click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#messages .msg').last()).toContainText('Starting over', { timeout: 20_000 });
  await expect(page.locator('.msg.assistant .body').first()).toHaveText('The first answer.');
});
