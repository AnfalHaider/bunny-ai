import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// LT-2: a chat on Claude Code signed in with an account is answered by that engine's own model: the model chip says so and never shows a Bunny model. Stand-in engine, nothing real.
test.beforeEach(async ({ request }) => {
  await resetProfile(request).catch(() => {});
  for (const id of ['claude-code', 'codex']) await request.delete(`/api/engines/${id}`).catch(() => {});
});
test.afterEach(async ({ request }) => {
  for (const id of ['claude-code', 'codex']) await request.delete(`/api/engines/${id}`).catch(() => {});
  await request.put('/api/settings', { data: { engine: 'bunny' } }).catch(() => {});
});

test('an account-mode Claude Code chat shows "Claude Code (account)" in the model chip; a Bunny chat still shows its model', async ({ page, request }) => {
  const made = await request.post('/api/sessions', { data: { title: 'engine chat', providerId: 'openai', model: 'openai/gpt-5.1-codex-max', engine: { id: 'claude-code', auth: 'account' } } });
  expect(made.ok(), await made.text()).toBeTruthy();
  const session = await made.json();
  const patched = await request.patch(`/api/sessions/${session.id}`, { data: { engine: { id: 'claude-code', auth: 'account' } } });
  expect(patched.ok(), await patched.text()).toBeTruthy();
  await page.goto(`/?s=${session.id}`);
  const chip = page.locator('#picker-button');
  await expect(chip).toContainText('Claude Code (account)');
  await expect(chip).not.toContainText('gpt-5.1-codex-max');
  const plain = await (await request.post('/api/sessions', { data: { title: 'plain chat' } })).json();
  await page.goto(`/?s=${plain.id}`);
  await expect(page.locator('#picker-button')).not.toContainText('(account)');
});

test('an engine chat with no providerId or model of its own still reads "Claude Code (account)", also when opened from another chat', async ({ page, request }) => {
  const plain = await (await request.post('/api/sessions', { data: { title: 'plain chat', providerId: 'openai', model: 'test-model-1' } })).json();
  await request.post('/api/sessions/' + plain.id + '/messages', { data: { content: 'hi', providerId: 'openai', model: 'test-model-1' } }).catch(() => {});
  const made = await request.post('/api/sessions', { data: { title: 'engine chat' } });
  const session = await made.json();
  const patched = await request.patch(`/api/sessions/${session.id}`, { data: { engine: { id: 'claude-code', auth: 'account' } } });
  expect(patched.ok(), await patched.text()).toBeTruthy();
  const saved = await (await request.get(`/api/sessions/${session.id}`)).json();
  expect([saved.providerId ?? null, saved.model ?? null]).toEqual([null, null]); // the case: no model of its own
  await page.goto(`/?s=${plain.id}`);
  await expect(page.locator('#picker-button')).not.toContainText('(account)');
  await page.goto(`/?s=${session.id}`);
  await expect(page.locator('#picker-button')).toContainText('Claude Code (account)');
});

test('the other way: from an engine chat to a Bunny chat with no model of its own, the chip no longer reads "Claude Code (account)"', async ({ page, request }) => {
  const eng = await (await request.post('/api/sessions', { data: { title: 'engine chat' } })).json();
  const patched = await request.patch(`/api/sessions/${eng.id}`, { data: { engine: { id: 'claude-code', auth: 'account' } } });
  expect(patched.ok(), await patched.text()).toBeTruthy();
  const bare = await (await request.post('/api/sessions', { data: { title: 'bare bunny chat' } })).json();
  expect([bare.providerId ?? null, bare.model ?? null]).toEqual([null, null]);
  await page.goto(`/?s=${eng.id}`);
  await expect(page.locator('#picker-button')).toContainText('Claude Code (account)');
  // inside the page, no reload: open the other chat from the rail
  await page.locator('.session-row[data-session="' + bare.id + '"] .session-link').click();
  await expect(page.locator('#picker-button')).not.toContainText('(account)');
  await page.locator('.session-row[data-session="' + eng.id + '"] .session-link').click();
  await expect(page.locator('#picker-button')).toContainText('Claude Code (account)');
});
