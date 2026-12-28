// The real search feeds the real download: a result of createLocalSearch is accepted by downloadFound and lands as a file of the person's own. Only the network and the runtime are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { createStore } from '../src/server/localStore.js';
import { createLocalSearch } from '../src/server/localSearch.js';
import { LOCAL_ARCHITECTURES } from '../src/server/localArchitectures.js';
import { makeZip } from './helpers-archives.js';
import { makeGguf } from './helpers-gguf.js';

const GB = 1024 ** 3;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'],
  files: { cpu: { name: 'x.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/x.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] } } } };
const GOOD = makeGguf({ arch: 'llama', contextLength: 32768 });
const stream = (buf) => (async function* () { yield buf; })();
const json = (value) => ({ status: 200, headers: {}, body: stream(Buffer.from(JSON.stringify(value))) });
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

const listing = { id: 'someone/Found-GGUF', sha: 'b'.repeat(40), gated: false, private: false, tags: ['gguf', 'license:apache-2.0'], gguf: { architecture: 'llama', context_length: 8192 },
  siblings: [{ rfilename: 'Found-Q4_K_M.gguf', size: GOOD.length, lfs: { sha256: sha(GOOD), size: GOOD.length } }] };
const hub = async (url) => {
  const u = new URL(url);
  if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
  if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
  if (u.pathname === '/api/models') return json([{ id: listing.id }]);
  if (u.pathname.startsWith('/api/models/')) return json(listing);
  if (u.hostname === 'huggingface.co') return { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/blob/x', 'x-linked-size': String(GOOD.length), 'x-linked-etag': `"${sha(GOOD)}"` }, body: [] };
  return { status: 200, headers: {}, body: stream(GOOD) };
};

test('what the real search returns is accepted by the real download', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-sd-')));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'app', 'home', 'win', 'drive']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), installDirs: [d('app')], home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home'), curatedTemplates: () => new Map(), memory: async () => ({ freeRam: 12 * GB, freeVram: null, gpu: false }) });
  const store = createStore({ dataDir: d('data'), places, rules });
  const lm = createRealLocalModels({
    dataDir: d('data'), list: [], pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null, rules, places, store, home: d('home'),
    search: createLocalSearch({ fetchImpl: hub, architectures: LOCAL_ARCHITECTURES }),
    pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
  });
  t.after(async () => { await lm.stopAll(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load();
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.chooseDownloadFolder(d('drive'));

  const { results } = await lm.searchModels('found');
  assert.equal(results.length, 1);
  await lm.downloadFound(results[0].key, { confirmed: true });
  const mine = await until(async () => (await lm.placesView()).own.find((e) => e.found));
  assert.deepEqual([mine.found.repo, mine.found.revision, mine.found.uploader], ['someone/Found-GGUF', 'b'.repeat(40), 'someone']);
});
