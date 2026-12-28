import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

import { connectAnthropic, resetProfile } from './helpers.js';

// 0.1.22 page fault (b): the model menu was closed when the chat arrived (the page drew the model button again over it). QA met it as "F-1 clicks the menu too early".
test.beforeEach(async ({ request }) => { await resetProfile(request); });

test('(b) a model menu opened while the chat is still arriving stays open when it arrives', async ({ page, request }) => {
  const folder = mkdtempSync(join(tmpdir(), 'bunny-menu-e2e-'));
  const list = await (await request.get('/api/providers')).json();
  if (!list.some((x) => x.id === 'anthropic' && x.status === 'connected')) await connectAnthropic(page);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  const made = await (await request.post('/api/sessions', { data: { title: 'Menu chat', workMode: 'code', folder, permissionMode: 'ask', providerId: 'anthropic', model: 'claude-sonnet-4-5' } })).json();
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route(new RegExp(`/api/sessions/${made.id}\\?seen=1`), async (route) => { await gate; await route.continue(); });
  await page.goto('/src/ui/index.html?s=' + made.id);
  await page.locator('#picker-button').click();
  await expect(page.locator('.picker-panel')).toBeVisible();
  release();
  await expect(page.locator('html')).toHaveAttribute('data-started', '1'); // the page has finished starting: the chat has arrived
  await expect(page.locator('.picker-panel'), 'the menu the person opened is still there').toBeVisible();
  await expect(page.locator('.picker-panel input'), 'and it still has the focus (the composer did not take it)').toBeFocused();
});
