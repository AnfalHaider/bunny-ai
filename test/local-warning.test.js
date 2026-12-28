/**
 * SP-7 (2026-12-29): the warning for a file that was not made by the model's maker: its words, when it is asked for, that Resume and the maker's own files never ask, and that these files are never offered to Auto.
 * Invented entries and stand-in hosts only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { downloadWarning } from '../src/server/localWarning.js';
import { rankModels } from '../src/ui/model-abilities.js';
import { createStore } from '../src/server/localStore.js';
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

const BASE = { name: 'Tiny Base', maker: 'Acme', repo: 'Acme/Tiny', licence: 'apache-2.0' };
const THIRD = { ...ENTRY, id: 'tiny-x', name: 'Tiny 1B (uncensored)', publisher: 'someone', uploader: 'someone', repo: 'someone/Tiny-X-GGUF', uncensored: true, baseModel: BASE };
const PREPARED = { ...ENTRY, id: 'tiny-p', name: 'Tiny 1B GGUF', publisher: 'someone', uploader: 'someone', repo: 'someone/Tiny-P-GGUF', baseModel: BASE };
const GGML = { ...ENTRY, id: 'tiny-g', publisher: 'ggml-org', repo: 'ggml-org/Tiny-GGUF', baseModel: BASE };

test('S9: the warning words are Security\'s, with the maker, the uploader and the file line filled in', () => {
  const w = downloadWarning(THIRD);
  assert.equal(w.title, 'This file was not made by Acme.');
  assert.deepEqual(w.bullets, [
    "Changed by someone. Its maker's safety limits are gone: it may give harmful or false answers.",
    'With tools on it can act on your files when you ask, or when a page or a file tells it to. Your permission mode applies.',
    'Bunny cannot see inside the file. A harmful one could take over the program that runs it, which can read your files and use the internet. Only download from people you trust.']);
  assert.equal(w.line, 'tiny-q4.gguf · 0.0 GB · huggingface.co');
});

test('S9: a third-party file that is a normal model says "prepared by", with no safety-limits sentence and no tools bullet; the maker\'s own and ggml-org\'s files carry none', () => {
  const w = downloadWarning(PREPARED);
  assert.equal(w.title, 'This file was prepared by someone, not by Acme.');
  assert.equal(w.bullets.length, 2);
  assert.equal(w.bullets[0], 'Prepared by someone.');
  assert.ok(!w.bullets.join(' ').includes('safety limits') && !w.bullets.join(' ').includes('With tools on'));
  assert.equal(downloadWarning(ENTRY), null);
  assert.equal(downloadWarning(GGML), null);
});

async function service(t, list) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-w-')));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'app', 'home', 'win']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), installDirs: [d('app')], home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home'), curatedTemplates: () => new Map(), memory: async () => ({ freeRam: 12 * GB, freeVram: null, gpu: false }) });
  const store = createStore({ dataDir: d('data'), places, rules });
  const lm = createRealLocalModels({
    dataDir: d('data'), list, pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null, rules, places, store, home: d('home'),
    pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
    launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }),
  });
  t.after(async () => { await lm.stopAll(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load();
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  return { lm };
}
const row = async (lm, id) => (await lm.status()).models.find((m) => m.id === id);

test('S9: the list shows the warning with the row; Download without the person\'s own Download on the card is refused, with it the download goes ahead; the maker\'s own file needs no confirmation', async (t) => {
  const { lm } = await service(t, [ENTRY, THIRD]);
  assert.equal((await row(lm, 'tiny')).warning, null);
  assert.equal((await row(lm, 'tiny-x')).uncensored, true);
  assert.match((await row(lm, 'tiny-x')).warning.title, /not made by Acme/);
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await row(lm, 'tiny')).state === 'ready');
  await assert.rejects(lm.download('tiny-x', { useDefault: true }), (e) => e.code === 'local.confirm' && e.status === 409);
  assert.equal((await row(lm, 'tiny-x')).state, 'none', 'nothing was started');
  await lm.download('tiny-x', { useDefault: true, confirmed: true });
  await until(async () => (await row(lm, 'tiny-x')).state === 'ready');
});

test('S9: Resume does not ask again, and the name of an uncensored model says so in the model menu', async (t) => {
  const { lm } = await service(t, [THIRD]);
  await lm.download('tiny-x', { useDefault: true, confirmed: true });
  await lm.pause('tiny-x').catch(() => {});
  await lm.resume('tiny-x');
  await until(async () => (await row(lm, 'tiny-x')).state === 'ready');
  const menu = await lm.pickerModels();
  assert.match(menu.find((m) => m.id === 'tiny-x').displayName, /\(uncensored\)/);
  assert.equal(menu.find((m) => m.id === 'tiny-x').uncensored, true);
});

test('S9: Auto never picks a local model, an uncensored one included', () => {
  const local = { id: 'tiny-x', providerId: 'bunny-local', displayName: 'Tiny 1B (uncensored)', toolsOk: true };
  for (const job of ['code', 'research', 'see', 'chat']) assert.deepEqual(rankModels([local], job), []);
});
