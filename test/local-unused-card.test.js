// The PC line names a graphics card the model program cannot use; a PC with no separate card says what it did before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { makeZip } from './helpers-archives.js';

const GB = 1024 ** 3;
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const sha = createHash('sha256').update(ZIP).digest('hex');
const asset = (name) => ({ name, url: `https://github.com/ggml-org/llama.cpp/releases/download/b100/${name}`, size: ZIP.length, sha256: sha, kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] });
const PINS = { 'llama-server': { tag: 'b100', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: asset('c.zip'), vulkan: asset('v.zip') } } };
const hub = async (url) => (new URL(url).hostname === 'github.com'
  ? { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] }
  : { status: 200, headers: {}, body: (async function* () { yield ZIP; })() });

async function unusedCard(t, card, devices = []) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-card-'));
  const lm = createRealLocalModels({ dataDir: dir, list: [], pins: PINS, fetchImpl: hub, gpuInfo: async () => card, vulkanRecorded: true, trial: async () => ({ ok: true, devices }), readMemory: () => ({ totalRam: 16 * GB, freeRam: 8 * GB }), freeSpace: async () => 50 * GB });
  t.after(async () => { await lm.stopAll(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  await lm.load(); await lm.setUp();
  for (const end = Date.now() + 15_000; !(await lm.status()).installed;) { assert.ok(Date.now() < end, 'set up'); await new Promise((r) => setTimeout(r, 30)); }
  return (await lm.status()).pc.unusedCard;
}

test('a card of an unproven maker, and a card the program lists nothing for, are named', async (t) => {
  assert.equal(await unusedCard(t, { vendor: 'AMD', name: 'AMD Radeon RX 6700 XT' }), 'AMD Radeon RX 6700 XT');
  assert.equal(await unusedCard(t, { vendor: 'NVIDIA', name: 'NVIDIA GeForce GT 710' }), 'NVIDIA GeForce GT 710');
});

test('no card, the processor\'s own graphics and a card in use are not named', async (t) => {
  assert.equal(await unusedCard(t, null), null);
  assert.equal(await unusedCard(t, { vendor: 'Intel', name: 'Intel(R) UHD Graphics 620' }), null);
  assert.equal(await unusedCard(t, { vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 3060' }, [{ name: 'NVIDIA GeForce RTX 3060', totalBytes: 12 * GB, freeBytes: 11 * GB }]), null);
});

test('the page shows the card by name with what that means, and keeps the old sentence otherwise', async () => {
  const ui = await readFile(new URL('../src/ui/local-models.js', import.meta.url), 'utf8');
  assert.match(ui, /p\.unusedCard \? `\$\{p\.unusedCard\}\. Bunny can't use this card for models, so they run in memory\.` : 'No separate graphics card\. Models run in memory\.'/);
});
