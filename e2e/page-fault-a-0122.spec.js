import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

import { connectAnthropic, pickFirstModel, resetProfile } from './helpers.js';

// 0.1.22 page faults, one test each (QA's list): (a) a message sent before the chat has loaded must not go out as Chat mode.
test.beforeEach(async ({ request }) => { await resetProfile(request); });

async function ensureProvider(page, request) {
  const list = await (await request.get('/api/providers')).json();
  if (!list.some((x) => x.id === 'anthropic' && x.status === 'connected')) await connectAnthropic(page);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
}

test('(a) a message sent while the chat is still loading is not sent as Chat mode, and the chat stays Code', async ({ page, request }) => {
  const folder = mkdtempSync(join(tmpdir(), 'bunny-early-e2e-'));
  await ensureProvider(page, request);
  const made = await (await request.post('/api/sessions', { data: { title: 'Early send', workMode: 'code', folder, permissionMode: 'ask' } })).json();
  await page.addInitScript(() => localStorage.setItem('bunny.workMode', 'chat')); // the last mode picked by hand was Chat
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route(new RegExp(`/api/sessions/${made.id}\\?seen=1`), async (route) => { await gate; await route.continue(); }); // the chat itself arrives late
  const sent = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/messages$/.test(r.url())) sent.push(r.postDataJSON()); });
  await page.goto('/src/ui/index.html?s=' + made.id);
  await pickFirstModel(page);
  await page.locator('#input').fill('hello before the chat arrived');
  await page.locator('#send').click();
  await expect.poll(() => sent.length, { timeout: 10_000 }).toBeGreaterThan(0);
  release();
  expect(sent[0].workMode, 'the page does not claim Chat for a chat it has not loaded').not.toBe('chat');
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  const after = await (await request.get(`/api/sessions/${made.id}`)).json();
  expect(after.workMode).toBe('code');
});
