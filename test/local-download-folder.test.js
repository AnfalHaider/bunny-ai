/**
 * B2: where downloads go. The free space shown is the download drive's; with no folder chosen a download asks instead of going to drive C:; free space that cannot be read refuses;
 * the runtime's cache lives in the download folder; a folder change removes a paused download's part files and nothing else; the folder is never Bunny's data folder or a protected place.
 * Invented folders and stand-in hosts only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile, realpath, symlink, readdir, lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { createStore, entryDir } from '../src/server/localStore.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { makeZip } from './helpers-archives.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const GB = 1024 ** 3;
const MODEL = Buffer.concat([Buffer.from('OK\n'), Buffer.alloc(4093, 5)]);
const ENTRY = { id: 'tiny', name: 'Tiny 1B', publisher: 'Acme', family: 'tiny', repo: 'Acme/Tiny-GGUF', revision: 'a'.repeat(40), file: 'tiny-q4.gguf', size: MODEL.length, sha256: sha(MODEL), licence: 'apache-2.0', gated: false, tools: true, toolsProof: 'S-LM2', kvBytesPerToken: 1024, nativeCtx: 32768 };
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'],
  files: { cpu: { name: 'x.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/x.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] } } } };
const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
const hub = async (url, { headers = {} } = {}) => {
  const u = new URL(url);
  if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
  if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
  if (u.hostname === 'huggingface.co') return { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/blob', 'x-linked-size': String(MODEL.length), 'x-linked-etag': `"${sha(MODEL)}"` }, body: [] };
  const from = headers.range ? Number(/bytes=(\d+)-/.exec(headers.range)[1]) : 0;
  return { status: from ? 206 : 200, headers: {}, body: stream(MODEL.subarray(from)) };
};
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

async function service(t, { freeSpace = null } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-df-')));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'app', 'home', 'win', 'drive-a', 'drive-b']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), installDirs: [d('app')], home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}), isProtected: (p) => p.toLowerCase().startsWith(d('protected').toLowerCase()) });
  await mkdir(d('protected', 'inner'), { recursive: true });
  const launched = [];
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home'), curatedTemplates: () => new Map(), memory: async () => ({ freeRam: 12 * GB, freeVram: null, gpu: false }) });
  const store = createStore({ dataDir: d('data'), places, rules });
  const lm = createRealLocalModels({
    dataDir: d('data'), list: [ENTRY], pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null, rules, places, store, home: d('home'), freeSpace,
    readMemory: () => ({ totalRam: 16 * GB, freeRam: 12 * GB }), readCommit: async () => null, // fixed numbers: what else runs on this PC must not decide these tests
    launch: async ({ args, cwd, env }) => { launched.push({ args, cwd, env }); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }); },
  });
  t.after(async () => { await lm.stopAll(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load();
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  return { root, d, lm, launched, rules };
}
const ready = async (lm) => until(async () => (await lm.status()).models[0].state === 'ready');

test('B2.1: the free space shown is the download drive\'s, and the shared status holds no folder path', async (t) => {
  const asked = [];
  const { d, lm } = await service(t, { freeSpace: async (p) => { asked.push(p); return p.toLowerCase().startsWith(d('drive-a').toLowerCase()) ? 7 * GB : 3 * GB; } });
  await lm.chooseDownloadFolder(d('drive-a'));
  const status = await lm.status();
  assert.equal(status.pc.freeDisk, 7 * GB);
  assert.equal((await lm.placesView()).download.freeBytes, 7 * GB);
  assert.ok(asked.some((p) => p.toLowerCase().startsWith(d('drive-a').toLowerCase())), 'the chosen folder was asked');
  assert.ok(!JSON.stringify(status).toLowerCase().includes('drive-a'), 'no folder path in the shared status');
});

test('B2.2: with no folder chosen a download asks (409) and never defaults silently; a chosen folder or an explicit yes goes ahead', async (t) => {
  const { d, lm } = await service(t);
  await assert.rejects(lm.download('tiny'), (e) => e.code === 'place.chooseFolder' && e.status === 409 && /Choose where/.test(e.message));
  assert.equal(existsSync(d('data', 'models', 'Acme__Tiny-GGUF')), false, 'nothing was written');
  await lm.download('tiny', { useDefault: true });
  await ready(lm);
  await lm.remove('tiny');
  await lm.chooseDownloadFolder(d('drive-a'));
  await lm.download('tiny');
  await ready(lm);
});

test('B2.3: free space that cannot be read refuses the download', async (t) => {
  let broken = false;
  const { d, lm } = await service(t, { freeSpace: async () => { if (broken) throw new Error('EIO'); return 50 * GB; } });
  await lm.chooseDownloadFolder(d('drive-a'));
  broken = true;
  await lm.download('tiny');
  const m = await until(async () => { const x = (await lm.status()).models[0]; return x.error ? x : null; });
  assert.match(m.error, /can't tell how much space is free/);
  assert.equal((await lm.status()).models[0].state === 'ready', false);
  const view = await lm.placesView();
  assert.equal(view.download.freeBytes, null);
});

test('B2.4: the runtime cache is in the download folder; with Bunny\'s own folder it stays where it was', async (t) => {
  const { d, lm, launched } = await service(t);
  await lm.chooseDownloadFolder(d('drive-a'));
  await lm.download('tiny'); await ready(lm);
  await lm.ensure('tiny', { who: 'window' });
  const want = join(d('drive-a'), 'Bunny models', '.cache');
  assert.equal(launched.at(-1).env.LLAMA_CACHE.toLowerCase(), want.toLowerCase());
  await lm.stopAll();
  await lm.remove('tiny');
  await lm.useDefaultDownloadFolder();
  await lm.download('tiny', { useDefault: true }); await ready(lm);
  await lm.ensure('tiny', { who: 'window' });
  assert.equal(launched.at(-1).env.LLAMA_CACHE.toLowerCase(), join(d('data'), 'models', '.cache').toLowerCase());
});

test('B2.4: Remove Bunny local takes the cache folders and nothing above them', async (t) => {
  const { d, lm } = await service(t);
  await lm.chooseDownloadFolder(d('drive-a'));
  const cache = join(d('drive-a'), 'Bunny models', '.cache');
  await mkdir(cache, { recursive: true }); await writeFile(join(cache, 'x'), 'x');
  await writeFile(join(d('drive-a'), 'keep.txt'), 'mine');
  await writeFile(join(d('drive-a'), 'Bunny models', 'neighbour.txt'), 'mine');
  await lm.removeAll();
  assert.equal(existsSync(cache), false);
  assert.equal(existsSync(join(d('drive-a'), 'keep.txt')), true);
  assert.equal(existsSync(join(d('drive-a'), 'Bunny models', 'neighbour.txt')), true);
});

async function pausedIn(t, setup) {
  const world = await service(t);
  const { d, lm } = world;
  await lm.chooseDownloadFolder(d('drive-a'));
  const dir = entryDir(join(d('drive-a'), 'Bunny models'), ENTRY);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${ENTRY.file}.part`), 'half'); await writeFile(join(dir, `${ENTRY.file}.part.json`), '{"done":4}');
  await writeFile(join(dir, 'neighbour.txt'), 'mine');
  await mkdir(join(dir, 'sub')); await writeFile(join(dir, 'sub', `${ENTRY.file}.part`), 'inside a sub-folder');
  await setup?.(dir, world);
  assert.equal((await lm.status()).models[0].state, 'paused', 'a half-written file shows as paused');
  return { ...world, dir };
}

test('B2.5: choosing another folder while a download is paused removes its two part files and nothing else', async (t) => {
  const { d, lm, dir } = await pausedIn(t);
  await lm.chooseDownloadFolder(d('drive-b'));
  const left = (await readdir(dir)).sort();
  assert.deepEqual(left, ['neighbour.txt', 'sub']);
  assert.equal(existsSync(join(dir, 'sub', `${ENTRY.file}.part`)), true, 'no recursion');
  assert.equal((await lm.status()).models[0].state, 'none', 'the paused entry is forgotten');
});

test('B2.5: clearing the folder does the same', async (t) => {
  const { lm, dir } = await pausedIn(t);
  await lm.useDefaultDownloadFolder();
  assert.deepEqual((await readdir(dir)).sort(), ['neighbour.txt', 'sub']);
});

test('B2.5: a link named like a part file survives, with its target', async (t) => {
  const world = await service(t);
  const { d, lm } = world;
  await lm.chooseDownloadFolder(d('drive-a'));
  const dir = entryDir(join(d('drive-a'), 'Bunny models'), ENTRY);
  await mkdir(dir, { recursive: true });
  const target = join(d('drive-b'), 'precious.bin'); await writeFile(target, 'precious');
  let linked = true;
  try { await symlink(target, join(dir, `${ENTRY.file}.part`), 'file'); } catch { linked = false; }
  if (!linked) { t.skip('this PC does not allow links without extra rights'); return; }
  await writeFile(join(dir, `${ENTRY.file}.part.json`), '{"done":4}');
  await lm.chooseDownloadFolder(d('drive-b'));
  assert.equal((await lstat(join(dir, `${ENTRY.file}.part`))).isSymbolicLink(), true, 'the link was left');
  assert.equal(existsSync(target), true, 'and what it points at');
  assert.equal(existsSync(join(dir, `${ENTRY.file}.part.json`)), false, 'the real sidecar went');
});

test('B2.5: a junction named like a part file survives, with what it points at', { skip: process.platform !== 'win32' && 'Windows junctions' }, async (t) => {
  const { d, lm } = await service(t);
  await lm.chooseDownloadFolder(d('drive-a'));
  const dir = entryDir(join(d('drive-a'), 'Bunny models'), ENTRY);
  await mkdir(dir, { recursive: true });
  const target = d('drive-b', 'precious'); await mkdir(target); await writeFile(join(target, 'keep.txt'), 'precious');
  await symlink(target, join(dir, `${ENTRY.file}.part`), 'junction');
  await lm.chooseDownloadFolder(d('drive-b'));
  assert.equal((await lstat(join(dir, `${ENTRY.file}.part`))).isSymbolicLink(), true);
  assert.equal(existsSync(join(target, 'keep.txt')), true);
});

test('B2.5: a folder the person is refused leaves the paused download alone', async (t) => {
  const { d, lm, dir } = await pausedIn(t);
  await assert.rejects(lm.chooseDownloadFolder(d('data')), (e) => e.code === 'place.data');
  assert.equal(existsSync(join(dir, `${ENTRY.file}.part`)), true);
  assert.equal((await lm.status()).models[0].state, 'paused');
});

test('B2.6: the chosen folder is never Bunny\'s data folder, inside it, or a protected place', async (t) => {
  const { d, lm } = await service(t);
  await mkdir(d('data', 'inner'), { recursive: true });
  for (const bad of [d('data'), d('data', 'inner'), d('data', 'models'), d('protected'), d('protected', 'inner'), d('win'), d('app')]) {
    await mkdir(bad, { recursive: true });
    await assert.rejects(lm.chooseDownloadFolder(bad), (e) => /^place\./.test(e.code), bad);
  }
  assert.equal((await lm.placesView()).download.custom, false, 'nothing was chosen');
});
