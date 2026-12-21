// QA 2026-12-21: phone access network adapters in the real window. Invented profile. Nothing is turned on (no listener opened).
import { _electron } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs'; import { join, resolve } from 'node:path'; import os from 'node:os';
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const env = { ...process.env, BUNNY_DATA_DIR: mkdtempSync(join(T, 'qa21-ad-d-')), BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
console.log('THIS PC (node os.networkInterfaces, IPv4):', JSON.stringify(Object.entries(os.networkInterfaces()).flatMap(([n, a]) => a.filter((x) => x.family === 'IPv4').map((x) => ({ n, a: x.address, internal: x.internal })))));
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + mkdtempSync(join(T, 'qa21-ad-u-'))], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3500); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded');
const base = new URL(win.url()).origin;
async function look(label, mock) {
  if (mock) await win.route('**/api/remote', async (route) => { if (route.request().method() !== 'GET') return route.continue(); const r = await route.fetch(); const j = await r.json(); await route.fulfill({ response: r, json: { ...j, ...mock } }); });
  await win.goto(`${base}/src/ui/settings.html?embed=1&section=desktop`); await wait(2500);
  const el = win.locator('#remote-adapter-row'); await win.locator('#remote-adapter-line').scrollIntoViewIfNeeded().catch(() => {});
  const res = await win.evaluate(() => ({ rowHidden: document.getElementById('remote-adapter-row').hidden, line: document.getElementById('remote-adapter-line').textContent, options: [...document.querySelectorAll('#remote-adapter option')].map((o) => o.textContent), selected: document.getElementById('remote-adapter').value, enabled: document.getElementById('remote-toggle')?.checked ?? null }));
  await win.screenshot({ path: join(OUT, `adapters-${label}.png`), fullPage: true }); console.log(label, JSON.stringify(res)); await win.unroute('**/api/remote').catch(() => {});
}
await look('real-this-pc');
await look('mocked-4-adapters', { enabled: false, networkAddress: '192.168.0.196', networkAdapter: 'Wi-Fi', adapterChosen: false, adapterMissing: false, adapters: [{ adapter: 'Wi-Fi', address: '192.168.0.196', virtual: false, vpn: false, defaultRoute: true }, { adapter: 'Ethernet 2', address: '10.0.4.8', virtual: false, vpn: false, defaultRoute: false }, { adapter: 'vEthernet (WSL)', address: '172.28.16.1', virtual: true, vpn: false, defaultRoute: false }, { adapter: 'Tailscale', address: '10.77.0.5', virtual: false, vpn: true, defaultRoute: false }] });
await app.close().catch(() => {});
