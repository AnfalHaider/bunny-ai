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

test('E7: with one adapter the line still says which address a phone uses (no list to choose from); a chosen adapter that is gone says so', async ({ page }) => {
  let current = { ...base, adapters: [ADAPTERS[0]] };
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}) }; });
  await page.route('**/api/remote', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: current }) : r.continue()));
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.locator('#remote-on')).toBeVisible();
  await expect(page.locator('#remote-adapter-row')).toBeVisible(); // SIGN-IN-ONCE: the address is always shown
  await expect(page.locator('#remote-adapter-line')).toContainText('Will open on Wi-Fi (192.168.1.20)');
  await expect(page.locator('#remote-adapter')).toBeHidden(); // nothing to choose between
  await expect(page.locator('#remote-adapter-note')).toBeHidden();
  current = { ...base, adapters: [ADAPTERS[0]], adapterMissing: true, adapterChosen: true, networkAddress: null };
  await page.reload();
  await expect(page.locator('#remote-adapter-line')).toHaveText("The adapter you chose isn't available now. Choose another, or let Bunny pick.");
});

test('E7 N1: when the adapter in use is a VPN, the row says who could reach Bunny and that the passcode is still needed', async ({ page }) => {
  const vpn = { adapter: 'Tailscale', address: '100.64.0.2', virtual: true, vpn: true, defaultRoute: false };
  const current = { ...base, enabled: true, url: 'http://10.9.0.2:52814/', networkAddress: '10.9.0.2', networkAdapter: 'Tailscale', adapterChosen: true, adapters: [ADAPTERS[0], { ...vpn, address: '10.9.0.2' }] };
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}) }; });
  await page.route('**/api/remote', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: current }) : r.continue()));
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.locator('#remote-adapter-line')).toContainText('Open on Tailscale (10.9.0.2).');
  await expect(page.locator('#remote-adapter-line')).toContainText('People on this VPN could reach Bunny (they still need the passcode).');
  await expect(page.locator('#remote-adapter option').nth(2)).toContainText('VPN: people on this VPN could reach Bunny');
});

test('E7 Design: at phone width (390 px) the adapter row stays inside its card, with a long adapter name and the note shown', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const long = { adapter: 'vEthernet (Default Switch with a very long name for a virtual adapter)', address: '172.22.48.1', virtual: true, vpn: false, defaultRoute: false };
  const current = { ...base, enabled: true, url: 'http://192.168.1.20:52814/', adapters: [ADAPTERS[0], long] };
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}) }; });
  await page.route('**/api/remote', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: current }) : r.continue()));
  await page.goto('/src/ui/settings.html?embed=1&section=desktop');
  await expect(page.locator('#remote-adapter-note')).toBeVisible();
  const right = await page.evaluate(() => ['remote-adapter', 'remote-adapter-note', 'remote-adapter-line'].map((id) => document.getElementById(id).getBoundingClientRect().right));
  for (const r of right) expect(r).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
