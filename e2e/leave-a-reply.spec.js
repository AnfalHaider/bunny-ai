import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// Leaving a chat while its reply is being written asks first: another chat, New chat, Back. The words already written stay in the chat. Invented profile.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function writing(page, request) {
  await resetProfile(request);
  model = await heldProvider([{ say: 'Half an answer' }]);
  await request.post('/api/providers/custom', { data: { name: 'Held model', baseUrl: model.url } });
  const other = await (await request.post('/api/sessions', { data: { title: 'the other chat', messages: [{ id: randomUUID(), role: 'user', kind: 'text', content: 'older talk', at: new Date().toISOString() }] } })).json();
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel [role="option"]').first().click();
  await page.evaluate(() => history.pushState(null, '', './index.html')); // something for Back to go to
  await page.locator('#input').fill('write slowly');
  await page.locator('#send').click();
  await expect(page.locator('#messages')).toContainText('Half an answer');
  return { other: other.id, mine: new URL(page.url()).searchParams.get('s') };
}

const dialog = (page) => page.locator('.confirm-modal');
const ways = {
  'another chat': (page, ids) => page.locator(`a.session-link[href*="${ids.other}"]`).click(),
  'New chat': (page) => page.locator('#new-chat').click(),
  'Back': (page) => page.evaluate(() => history.back()),
};

for (const [name, leave] of Object.entries(ways)) {
  test(`${name} during a reply asks first; Stay keeps it going, Leave goes and the written words stay saved`, async ({ page, request }) => {
    test.setTimeout(90_000);
    const ids = await writing(page, request);
    await leave(page, ids);
    await expect(dialog(page)).toContainText('The reply is still being written.');
    await expect(dialog(page)).toContainText('If you leave now, it stops.');
    await dialog(page).getByRole('button', { name: 'Stay' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#stop')).toBeVisible();
    await expect(page.locator('#messages')).toContainText('Half an answer');
    expect(new URL(page.url()).searchParams.get('s')).toBe(ids.mine);
    await leave(page, ids);
    await dialog(page).getByRole('button', { name: 'Leave' }).click();
    await expect(page.locator('#stop')).toBeHidden();
    await expect(page.locator('#messages')).not.toContainText('Half an answer');
    await expect.poll(async () => JSON.stringify((await (await request.get(`/api/sessions/${ids.mine}`)).json()).messages)).toContain('Half an answer');
  });
}

test('with nothing being written there is no question', async ({ page, request }) => {
  await resetProfile(request);
  await page.goto('/');
  await page.locator('#new-chat').click();
  await expect(dialog(page)).toHaveCount(0);
});
