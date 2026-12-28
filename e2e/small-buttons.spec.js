// "Open the chat" on a schedule that has run, and "Try it: Open the bar" for Quick ask (Bunny's own window only).
import { test, expect } from '@playwright/test';

import { resetProfile } from './helpers.js';

test('a schedule that has run offers its chat, and the click opens it; one that has not run offers none', async ({ page }) => {
  await page.request.put('/api/settings', { data: { firstRunDone: true } });
  for (const old of await (await page.request.get('/api/schedules')).json()) await page.request.delete(`/api/schedules/${old.id}`);
  await resetProfile(page.request); // an invented profile with a connected model
  await page.request.post('/api/providers/anthropic/connect', { data: { apiKey: 'sk-test-000000000000' } }); // the fake upstream answers
  const model = (await (await page.request.get('/api/models')).json()).models?.[0] ?? (await (await page.request.get('/api/models')).json())[0];
  const made = await (await page.request.post('/api/schedules', { data: { name: 'Morning list', prompt: 'say hello', everyMinutes: 1440, providerId: model.providerId, model: model.id } })).json();
  await page.request.post('/api/schedules', { data: { name: 'Never ran', prompt: 'say hello', everyMinutes: 1440, enabled: false } });
  await page.request.post(`/api/schedules/${made.id}/run`, { data: {} });
  await expect.poll(async () => (await (await page.request.get('/api/schedules')).json()).find((s) => s.id === made.id)?.lastSession ?? '').not.toBe('');
  const session = (await (await page.request.get('/api/schedules')).json()).find((s) => s.id === made.id).lastSession;

  await page.goto('/src/ui/index.html');
  await page.locator('#nav-schedules').click();
  const frame = page.frameLocator('#settings-frame');
  const open = frame.getByRole('button', { name: 'Open the chat' });
  await expect(open).toHaveCount(1);
  await open.click();
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`s=${session}`));
  await page.request.delete(`/api/schedules/${made.id}`);
});

test('Quick ask: "Open the bar" is there only in Bunny\'s window with Quick ask on, and calls it', async ({ page }) => {
  await page.request.put('/api/settings', { data: { firstRunDone: true } });
  await page.addInitScript(() => {
    window.bunnyDesktop = {
      getPrefs: async () => ({ quickAskEnabled: true, quickAskShortcut: 'Ctrl+Alt+Space', closeToTray: true }),
      setPrefs: async () => ({ quickAskEnabled: false, closeToTray: true }),
      openInBrowser: async () => ({}),
      quickAsk: { take: async () => null, onNewChat: () => () => {}, open: async () => { window.top.__bar = (window.top.__bar ?? 0) + 1; return { ok: true }; } },
    };
  });
  await page.goto('/src/ui/settings.html?section=desktop');
  const open = page.getByRole('button', { name: 'Open the bar' });
  await open.click();
  await expect.poll(() => page.evaluate(() => window.__bar)).toBe(1);
  await page.locator('#quick-ask').evaluate((el) => el.click()); // off: nothing to open
  await expect(open).toBeHidden();
});
