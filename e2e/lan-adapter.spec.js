import { test, expect } from '@playwright/test';

// E7: Settings names the network adapter phone access uses and lets the person pick another. The server's rules are tested in test/lan-adapter.test.js; here the answers are made up.
const ADAPTERS = [
  { adapter: 'Wi-Fi', address: '192.168.1.20', virtual: false, defaultRoute: true },
  { adapter: 'vEthernet (WSL)', address: '172.22.48.1', virtual: true, defaultRoute: false },
];
const base = { enabled: false, url: null, signedIn: 0, autoChats: [], devices: [], hasPasscode: true, notOpened: '', networkAddress: '192.168.1.20', networkAdapter: 'Wi-Fi', adapterChosen: false, adapterMissing: false, adapters: ADAPTERS };

test.use({ viewport: { width: 1100, height: 760 } });

test('E7: the adapter line says which one Bunny picked and why; the list marks the virtual one; picking another while on sends its name, never an address', async ({ page }) => {
  const puts = [];
  let current = { ...base, enabled: true, url: 'http://192.168.1.20:52814/' };
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}) }; });
  await page.route('**/api/remote', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: current });
    puts.push(r.request().postDataJSON());
    current = { ...current, adapterChosen: true, networkAddress: '172.22.48.1', networkAdapter: 'vEthernet (WSL)' };
    return r.fulfill({ json: current });
  });
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.locator('#remote-adapter-line')).toHaveText('Open on Wi-Fi (192.168.1.20), picked by Bunny: the one with your internet connection.');
  await expect(page.locator('#remote-adapter option')).toHaveText(['Let Bunny pick (recommended)', 'Wi-Fi · 192.168.1.20 · has your internet connection', 'vEthernet (WSL) · 172.22.48.1 · virtual, a phone usually cannot reach it']);
  await expect(page.locator('#remote-adapter-note')).toBeVisible();
  await page.locator('#remote-adapter').selectOption('vEthernet (WSL)');
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0]).toEqual({ enabled: true, adapter: 'vEthernet (WSL)' });
  await expect(page.locator('#remote-adapter-line')).toContainText('vEthernet (WSL) (172.22.48.1)');
});

test('E7: with one adapter the row is not shown; a chosen adapter that is gone says so', async ({ page }) => {
  let current = { ...base, adapters: [ADAPTERS[0]] };
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}) }; });
  await page.route('**/api/remote', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: current }) : r.continue()));
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.locator('#remote-on')).toBeVisible();
  await expect(page.locator('#remote-adapter-row')).toBeHidden();
  current = { ...base, adapters: [ADAPTERS[0]], adapterMissing: true, adapterChosen: true, networkAddress: null };
  await page.reload();
  await expect(page.locator('#remote-adapter-line')).toHaveText("The adapter you chose isn't available now. Choose another, or let Bunny pick.");
});
