/**
 * E7 (live-test audit): phone access picks the adapter with the default route, not the first private address (a WSL, Hyper-V, Docker or VPN adapter can come first);
 * the Settings status names the adapter and lists the others; a choice is an adapter NAME checked against this PC's own adapters; and a choice that is gone fails closed.
 * Invented adapters only; nothing is opened on a real network.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { lanCandidates, chooseLan, findLanAddress, defaultRouteAlias } from '../src/server/remoteAccess.js';
import { startApp } from './helpers.js';

const v4 = (address, extra = {}) => [{ family: 'IPv4', address, internal: false, mac: '00:11:22:33:44:55', ...extra }];
const WORLD = {
  'vEthernet (WSL (Hyper-V firewall))': v4('172.22.48.1', { mac: '00:15:5d:aa:bb:cc' }),
  'vEthernet (Default Switch)': v4('172.30.0.1', { mac: '00:15:5d:aa:bb:dd' }),
  'Ethernet 2': v4('10.8.0.2'), // not virtual by name, no default route
  'Wi-Fi': v4('192.168.1.20'), // the one with the internet
  Loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
};

test('the adapter with the default route comes first, virtual ones last, loopback and public addresses never', () => {
  const list = lanCandidates(WORLD, { defaultAlias: 'Wi-Fi' });
  assert.deepEqual(list.map((c) => c.adapter), ['Wi-Fi', 'Ethernet 2', 'vEthernet (WSL (Hyper-V firewall))', 'vEthernet (Default Switch)']);
  assert.equal(list[0].defaultRoute, true);
  assert.equal(list.at(-1).virtual, true);
  assert.equal(findLanAddress(WORLD, { defaultAlias: 'Wi-Fi' }), '192.168.1.20');
  assert.equal(findLanAddress({ e: v4('203.0.113.5') }), null, 'a public address is not local network');
});

test('without a default route answer, real adapters still beat virtual ones, in the order Windows lists them', () => {
  assert.equal(findLanAddress(WORLD), '10.8.0.2');
  assert.equal(findLanAddress({ 'Docker NAT': v4('172.17.0.1'), 'Wi-Fi': v4('192.168.0.9') }), '192.168.0.9');
});

test('a PC whose only connection is a Hyper-V switch still gets that address; virtual by the maker\'s address prefix is caught too', () => {
  assert.equal(findLanAddress({ 'vEthernet (External)': v4('192.168.1.7', { mac: '00:15:5d:00:00:01' }) }), '192.168.1.7');
  const odd = lanCandidates({ 'Local Area Connection': v4('192.168.56.1', { mac: '08:00:27:11:22:33' }), Wi: v4('192.168.1.2') });
  assert.deepEqual(odd.map((c) => [c.adapter, c.virtual]), [['Wi', false], ['Local Area Connection', true]]);
  for (const name of ['WSL', 'Tailscale', 'OpenVPN TAP-Windows6', 'VMware Network Adapter VMnet8', 'VirtualBox Host-Only Network']) assert.equal(lanCandidates({ [name]: v4('192.168.9.9') })[0].virtual, true, name);
});

test('N1: VPN and tunnel adapters are flagged so Settings can say who could reach Bunny through them', () => {
  const by = Object.fromEntries(lanCandidates({ 'Tailscale': v4('10.9.0.1'), 'OpenVPN TAP-Windows6': v4('10.8.0.1'), 'Wi-Fi': v4('192.168.1.2'), 'vEthernet (WSL)': v4('172.20.0.1') }).map((c) => [c.adapter, c.vpn]));
  assert.deepEqual(by, { Tailscale: true, 'OpenVPN TAP-Windows6': true, 'Wi-Fi': false, 'vEthernet (WSL)': false });
});

test('a chosen adapter is used only when it is there now with a private address; one that is gone is "missing", never replaced silently', () => {
  assert.equal(chooseLan(WORLD, { defaultAlias: 'Wi-Fi', preferred: 'Ethernet 2' }).address, '10.8.0.2');
  const gone = chooseLan(WORLD, { defaultAlias: 'Wi-Fi', preferred: 'Wi-Fi 9' });
  assert.equal(gone.address, null); assert.equal(gone.missing, true);
  assert.equal(chooseLan(WORLD, { preferred: 'Loopback' }).missing, true, 'loopback is not a candidate');
  assert.equal(chooseLan(WORLD, { preferred: '' }).auto, true);
});

test('the default-route answer: Windows only, trimmed, cached, and a failed question gives null (so the order falls back to names)', async () => {
  assert.equal(await defaultRouteAlias({ platform: 'linux', run: async () => 'Wi-Fi' }), null);
  assert.equal(await defaultRouteAlias({ platform: 'win32', run: async () => '  Wi-Fi \r\n' }), 'Wi-Fi');
  assert.equal(await defaultRouteAlias({ platform: 'win32', run: async () => { throw new Error('no powershell'); } }), null);
  assert.equal(await defaultRouteAlias({ platform: 'win32', run: async () => '' }), null);
});

async function app(t, extra) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-e7-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return startApp(t, { dataDir: dir, networkProfile: async () => null, lanInterfaces: WORLD, lanDefaultAlias: 'Wi-Fi', ...extra });
}
const json = { 'content-type': 'application/json' };

test('Settings status names the adapter in use and lists the others, virtual ones marked', async (t) => {
  const { base } = await app(t);
  const s = await (await fetch(`${base}/api/remote`)).json();
  assert.equal(s.networkAddress, '192.168.1.20');
  assert.equal(s.networkAdapter, 'Wi-Fi');
  assert.equal(s.adapterChosen, false);
  assert.equal(s.adapters.length, 4);
  assert.equal(s.adapters.find((a) => a.adapter === 'vEthernet (Default Switch)').virtual, true);
});

test('turning on with an adapter that is not on this PC is refused (it fails closed, nothing opens, nothing is saved); a request can name an adapter, never an address', async (t) => {
  const { base } = await app(t);
  const put = (body) => fetch(`${base}/api/remote`, { method: 'PUT', headers: json, body: JSON.stringify(body) });
  const gone = await put({ enabled: true, generate: true, adapter: 'Wi-Fi 9' });
  assert.equal(gone.status, 400); assert.equal((await gone.json()).code, 'remote.adapter');
  const address = await put({ enabled: true, generate: true, adapter: '192.168.1.20' });
  assert.equal(address.status, 400, 'an address is not an adapter name');
  const notString = await put({ enabled: true, generate: true, adapter: { a: 1 } });
  assert.equal(notString.status, 400);
  const s = await (await fetch(`${base}/api/remote`)).json();
  assert.equal(s.enabled, false);
});
