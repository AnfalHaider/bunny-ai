/**
 * A model that does not fit beside the graphics card: when the Vulkan program says the card's own memory ran out, Bunny starts it once more in memory only, remembers that for the
 * session, and says so. A second failure, or a failure that is not Vulkan's, is not retried. The program is a stand-in (test/fixtures/fake-llama-server.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { NO_CARD_WORDS } from '../src/server/localFit.js';
import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { makeZip } from './helpers-archives.js';
import { makeGguf } from './helpers-gguf.js';
import { buildArgv, checkArgv, FORBIDDEN_FLAGS } from '../src/server/localRuntime.js';
import { chooseSsdContext, SSD_CAP_WORDS } from '../src/server/localFit.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const GB = 1024 ** 3;
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const asset = (name) => ({ name, url: `https://github.com/ggml-org/llama.cpp/releases/download/b12760/${name}`, size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] });
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: asset('c.zip'), vulkan: asset('v.zip') } } };
const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

async function world(t, { first = 'OK', oom = '1' } = {}, card = { free: 11 }, { ownFiles = false, fileB = null, sizeB = null, env: extraEnv = {} } = {}) {
  const body = Buffer.concat([Buffer.from(`${first}\n`), Buffer.alloc(4093, 5)]);
  const LIST = [{ id: 'big', name: 'Big 7B', publisher: 'Acme', family: 'big', repo: 'Acme/Big-GGUF', revision: 'a'.repeat(40), file: 'big-q4.gguf', size: body.length, sha256: sha(body), licence: 'apache-2.0', gated: false, tools: true, toolsProof: 'S-LM2', kvBytesPerToken: 1024, nativeCtx: 32768,
    baseModel: { name: 'Big 7B', maker: 'Acme', repo: 'Acme/Big', licence: 'apache-2.0' } }];
  const hub = async (url, { headers = {} } = {}) => {
    const u = new URL(url);
    if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
    if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
    if (u.hostname === 'huggingface.co') return { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/blob', 'x-linked-size': String(body.length), 'x-linked-etag': `"${sha(body)}"` }, body: [] };
    const from = headers.range ? Number(/bytes=(\d+)-/.exec(headers.range)[1]) : 0;
    return { status: from ? 206 : 200, headers: {}, body: stream(body.subarray(from)) };
  };
  const dir = await mkdtemp(join(tmpdir(), 'bunny-nc-'));
  const argvs = [];
  let ownPlaces;
  if (ownFiles) { // two files of the person's own (no sha256): the real folder places, with the check before a start answered for them
    const home = join(dir, 'home'); await mkdir(home, { recursive: true });
    const rules = createFolderRules({ dataDir: dir, home, env: { SystemRoot: join(dir, 'win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
    const real = createPlaces({ dataDir: dir, rules, home });
    const files = { a: join(dir, 'own-a.gguf'), b: join(dir, 'own-b.gguf') };
    for (const [k, f] of Object.entries(files)) await writeFile(f, k === 'b' && fileB ? fileB : Buffer.concat([Buffer.from('OK\n'), Buffer.alloc(5000, 7)]));
    ownPlaces = { ...real, verifyForStart: async (id) => ({ rec: { name: `Own ${id}`, size: id === 'b' && sizeB ? sizeB : 5004 + (id === 'b' ? 1 : 0), kvBytesPerToken: 100, contextLength: 8192, format: 'x' }, real: files[id] }) };
  }
  const build = () => createRealLocalModels({ ...(ownPlaces ? { places: ownPlaces } : {}),
    dataDir: dir, list: LIST, pins: PINS, fetchImpl: hub, gpuInfo: async () => ({ vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 3060', ...(card.driver ? { driver: card.driver } : {}) }), vulkanRecorded: true,
    trial: async () => ({ ok: true, devices: [{ name: 'NVIDIA GeForce RTX 3060', totalBytes: 12 * GB, freeBytes: card.free * GB }] }),
    pc: async () => ({ totalRam: 16 * GB, freeRam: (card.ram ?? 12) * GB, vram: 12 * GB, freeVram: card.free * GB, freeCommit: 30 * GB, gpu: true, freeDisk: 100 * GB, gpuName: 'NVIDIA GeForce RTX 3060' }),
    launch: async ({ args, cwd, env }) => { argvs.push(args); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH, FAKE_LLAMA_VULKAN_OOM: oom, ...extraEnv } }); },
  });
  const lm = build();
  t.after(async () => { await lm.stopAll(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load(); await lm.setUp(); await until(async () => (await lm.status()).installed);
  assert.equal((await lm.status()).runtime.backend, 'vulkan');
  await lm.download('big', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  const starts = () => argvs.filter((a) => a.includes('-m'));
  const hasNone = (a) => a.includes('--device') && a[a.indexOf('--device') + 1] === 'none';
  const hasSplit = (a) => a.includes('--no-op-offload') && a[a.indexOf('-ub') + 1] === '128';
  const log = async () => { await new Promise((r) => setTimeout(r, 200)); return readFile(join(dir, 'logs', 'local-model.log'), 'utf8').catch(() => ''); };
  return { lm, starts, hasNone, hasSplit, log, dir, argvs, build };
}

test('the card\'s own memory ran out: one more start in memory only (one failed start at most); it is remembered and the next start goes straight there; the card settings are never used; the person is told', async (t) => {
  const { lm, starts, hasNone, hasSplit, log } = await world(t);
  const run = await lm.ensure('big', { who: 'window' });
  assert.ok(run.pid);
  assert.equal(starts().length, 2, 'ordinary failed, memory only loaded');
  assert.equal(hasNone(starts()[0]), false); assert.equal(hasNone(starts()[1]), true);
  assert.ok(!starts().some((a) => hasSplit(a) || a.includes('--no-op-offload') || a.includes('-ub')), 'no start uses the card settings');
  assert.equal((await lm.status()).running.note, NO_CARD_WORDS);
  const text = await log();
  assert.match(text, /start-failed/); assert.match(text, /retry=no-card/); assert.match(text, /mode=memory/); assert.doesNotMatch(text, /card-settings|mode=split/);
  await lm.stopNow();
  await lm.ensure('big', { who: 'window' });
  assert.equal(starts().length, 3, 'one start, no failed attempt first');
  assert.equal(hasNone(starts()[2]), true);
});

test('a remembered "memory only" is forgotten after a graphics driver change, and kept while the driver is the same', async (t) => {
  const card = { free: 11, driver: '31.0.1' };
  const { lm, starts, hasNone, build } = await world(t, {}, card);
  await lm.ensure('big', { who: 'window' });
  await lm.stopNow(); await lm.stopAll();
  const same = build();
  await same.ensure('big', { who: 'window' });
  assert.equal(starts().length, 3, 'same driver: straight to memory only');
  await same.stopNow(); await same.stopAll();
  card.driver = '32.0.2';
  const updated = build();
  await updated.ensure('big', { who: 'window' });
  assert.equal(starts().length, 5, 'new driver: the ordinary start is tried again');
  assert.equal(hasNone(starts()[3]), false);
  await updated.stopNow(); await updated.stopAll();
});

test('a running model\'s fit does not count its own memory against it', async (t) => {
  const card = { free: 11 };
  const { lm } = await world(t, { oom: '0' }, card);
  const fit = async () => (await lm.status()).models[0].fit;
  const before = await fit();
  await lm.ensure('big', { who: 'window' });
  card.free = 0; card.ram = 0.2; // what the running model itself now holds
  assert.equal(await fit(), before);
  await lm.stopNow();
  assert.notEqual(await fit(), before, 'stopped, the free memory counts again');
  await lm.stopAll();
});

test('a record of the card settings from another profile is not accepted: the start is ordinary, then memory only', async (t) => {
  const { lm, starts, hasNone, hasSplit, dir, build } = await world(t);
  await lm.ensure('big', { who: 'window' }); // records memory only under its key
  await lm.stopNow(); await lm.stopAll();
  const file = join(dir, 'local-models.json');
  const state = JSON.parse(await readFile(file, 'utf8'));
  const [key] = Object.keys(state.cardModes);
  state.cardModes[key].mode = 'split';
  await writeFile(file, JSON.stringify(state));
  const again = build();
  await again.ensure('big', { who: 'window' });
  assert.ok(!starts().some((a) => hasSplit(a)), 'never started with the card settings');
  assert.equal(starts().length, 4, 'ordinary failed again, then memory only');
  assert.equal(hasNone(starts()[3]), true);
  await again.stopAll();
});

test('memory only is remembered per model: one of the person\'s own files falling back to memory does not send another own file straight to memory', async (t) => {
  const { lm, starts, hasNone } = await world(t, {}, { free: 11 }, { ownFiles: true });
  await lm.ensure('own:a', { who: 'window' });
  assert.equal(starts().length, 2, 'file A: ordinary failed, memory only loaded');
  assert.equal(hasNone(starts()[0]), false); assert.equal(hasNone(starts()[1]), true);
  await lm.stopNow(); await lm.ensure('own:a', { who: 'window' });
  assert.equal(starts().length, 3, 'file A remembered');
  await lm.stopNow(); await lm.ensure('own:b', { who: 'window' });
  assert.equal(starts().length, 5, 'file B tried the card first (failed), then memory only');
  assert.equal(hasNone(starts()[3]), false, 'file B started ordinary first');
  assert.equal(hasNone(starts()[4]), true);
});

test('memory only stays remembered; it is forgotten when Use graphics card is switched', async (t) => {
  const { lm, starts } = await world(t);
  await lm.ensure('big', { who: 'window' });
  await lm.stopNow(); await lm.ensure('big', { who: 'window' });
  assert.equal(starts().length, 3, 'remembered');
  await lm.stopNow();
  await lm.settings({ useGpu: false }); await lm.settings({ useGpu: true });
  await lm.ensure('big', { who: 'window' });
  assert.equal(starts().length, 5, 'forgotten after the card setting changed: the ordinary start failed first again');
});

test('memory only is forgotten when the card has 1 GiB more free than when it was recorded, and keeps the larger figure for the same way', async (t) => {
  const card = { free: 10 };
  const { lm, starts } = await world(t, { oom: '1' }, card);
  await lm.ensure('big', { who: 'window' }); // recorded at 10
  assert.equal(starts().length, 2);
  await lm.stopNow(); card.free = 8.5; await lm.ensure('big', { who: 'window' }); // measured low (another model held the card)
  assert.equal(starts().length, 3, 'remembered');
  await lm.stopNow(); card.free = 10; await lm.ensure('big', { who: 'window' }); // idle again
  assert.equal(starts().length, 4, 'still remembered: the larger figure was kept');
  await lm.stopNow(); card.free = 11.5; await lm.ensure('big', { who: 'window' });
  assert.equal(starts().length, 6, 'a gigabyte more free: forgotten, the ordinary start is tried again first');
});

test('Stop between attempts ends the start: no further attempt', async (t) => {
  const { lm, starts } = await world(t);
  const p = lm.ensure('big', { who: 'window' }).catch((e) => e);
  await new Promise((r) => setTimeout(r, 30));
  await lm.stopNow();
  const r = await p;
  assert.ok(r instanceof Error || r?.pid, 'ended');
  assert.ok(starts().length <= 2, `no further attempt after Stop (${starts().length})`);
});

test('both starts fail: the person gets the memory words and there is no third start', async (t) => {
  const { lm, starts } = await world(t, { oom: 'always' });
  await assert.rejects(lm.ensure('big', { who: 'window' }), (e) => e.code === 'local.memory' && /not enough memory/i.test(e.message));
  assert.equal(starts().length, 2, 'ordinary, memory only');
  assert.equal((await lm.status()).running, null);
});

test('a failure that is not the graphics card\'s memory is not retried', async (t) => {
  const { lm, starts } = await world(t, { first: 'OOM', oom: '0' });
  await assert.rejects(lm.ensure('big', { who: 'window' }), (e) => e.code === 'local.memory');
  assert.equal(starts().length, 1);
});

test('the caller goes away while the model is still starting: that start ends, nothing is loaded, and no other way (memory only) is tried', async (t) => {
  const { lm, starts } = await world(t, { first: 'SLOW:4000', oom: '0' });
  const ctl = new AbortController();
  const p = lm.ensure('big', { who: 'window', signal: ctl.signal }).catch((e) => e);
  await new Promise((r) => setTimeout(r, 700)); ctl.abort();
  const r = await p;
  assert.ok(r instanceof Error, 'the start was cancelled');
  assert.equal(starts().length, 1, 'no further attempt');
  assert.equal((await lm.status()).running, null);
});

test('a card that failed is remembered even when memory only failed too: the next start does not try the card again', async (t) => {
  const { lm, starts, hasNone } = await world(t, { oom: 'always' });
  await assert.rejects(lm.ensure('big', { who: 'window' }));
  assert.equal(starts().length, 2);
  await assert.rejects(lm.ensure('big', { who: 'window' }));
  assert.equal(starts().length, 3, 'memory only, straight away');
  assert.equal(hasNone(starts()[2]), true);
});

test('what is remembered about the card does not depend on the context, which moves with the free memory', async (t) => {
  const { lm, dir } = await world(t);
  await lm.ensure('big', { who: 'window' });
  const [key] = Object.keys(JSON.parse(await readFile(join(dir, 'local-models.json'), 'utf8')).cardModes);
  assert.doesNotMatch(key, /\|(?:32768|16384|8192)$/);
});

test('two starts asked at once are one start, logged once; while it loads, the model keeps the context it is loading with', async (t) => {
  const card = { free: 11 };
  const { lm, starts, log } = await world(t, { first: 'SLOW:1500', oom: '0' }, card);
  const first = lm.ensure('big', { who: 'window' });
  await until(() => starts().length === 1);
  card.ram = 0.1; card.free = 0.1; // the loading model holds the memory now
  const listed = (await lm.pickerModels())[0];
  const second = lm.ensure('big', { who: 'window' });
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.pid, b.pid);
  assert.equal(starts().length, 1);
  assert.equal(listed.contextLength, a.ctx);
  assert.equal(listed.toolsOk, true);
  assert.equal((await log()).split('\n').filter((l) => / start /.test(` ${l} `)).length, 1);
});

const has = (a, flag) => a.includes(flag);
const SSD = ['--load-mode', '--no-repack', '--lazy-mode'];
const EXPERTS = makeGguf({ extra: [['llama.expert_count', 4, 8]] });
const PLAIN = makeGguf();

test('Split by layers gives the card no layer number; Experts in memory keeps them there only for a model whose header says it has experts', async (t) => {
  const { lm, starts } = await world(t, { oom: '0' }, { free: 11 }, { ownFiles: true, fileB: EXPERTS });
  await lm.ensure('big', { who: 'window' });
  assert.ok(has(starts()[0], '-ngl'), 'Automatic is as before');
  await lm.settings({ modelShare: 'layers' });
  await lm.ensure('big', { who: 'window' });
  assert.ok(!has(starts()[1], '-ngl') && !has(starts()[1], '--cpu-moe') && !has(starts()[1], '--device'));
  await lm.settings({ modelShare: 'experts' });
  await lm.ensure('own:b', { who: 'window' });
  assert.ok(has(starts()[2], '--cpu-moe') && starts()[2][starts()[2].indexOf('-ngl') + 1] === '99');
  await lm.stopNow();
  await lm.ensure('own:a', { who: 'window' }); // no experts in it: split by layers
  assert.ok(!has(starts()[3], '--cpu-moe') && !has(starts()[3], '-ngl'));
});

test('the SSD flags only for a model that does not fit: card or not, three ways of sharing, switch on or off', async (t) => {
  const flags = (a) => a.map((x, i) => (['--port', '--api-key-file'].includes(a[i - 1]) ? '*' : x)).join(' ');
  for (const fits of [true, false]) {
    const { lm, starts } = await world(t, { oom: '0' }, { free: 11 }, { ownFiles: true, fileB: EXPERTS, sizeB: fits ? null : 25 * GB });
    for (const useGpu of [true, false]) {
      for (const modelShare of ['auto', 'layers', 'experts']) {
        const lines = {};
        for (const useSsd of [false, true]) {
          const what = `fits=${fits} card=${useGpu} ${modelShare} ssd=${useSsd}`;
          await lm.settings({ useGpu, modelShare, useSsd });
          await lm.stopNow();
          if (!fits && !useSsd) { await assert.rejects(lm.ensure('own:b', { who: 'window' }), (e) => e.code === 'local.memory', what); continue; }
          await lm.ensure('own:b', { who: 'window' });
          const a = starts().at(-1);
          lines[useSsd] = flags(a);
          assert.ok(!has(a, '-fit') && !has(a, '--fit'), what);
          assert.equal(SSD.every((f) => has(a, f)), !fits, what);
          assert.equal(SSD.some((f) => has(a, f)), !fits, what);
          assert.equal(has(a, '--cpu-moe'), useGpu && modelShare === 'experts', what);
          assert.equal(has(a, '-ngl'), useGpu && (modelShare === 'experts' || (fits && modelShare === 'auto')), what);
          assert.equal(has(a, '--device'), !useGpu, what);
        }
        if (fits) assert.equal(lines.true, lines.false, `a model that fits: the same line word for word, card=${useGpu} ${modelShare}`);
      }
    }
  }
});

test('an SSD start the card cannot take goes once more without the card and keeps the SSD; if that fails too, one plain sentence', async (t) => {
  const half = await world(t, { oom: '1' }, { free: 11 }, { ownFiles: true, sizeB: 25 * GB });
  await half.lm.settings({ useSsd: true });
  await half.lm.ensure('own:b', { who: 'window' });
  assert.equal(half.starts().length, 2);
  assert.ok(half.hasNone(half.starts()[1]) && SSD.every((f) => has(half.starts()[1], f)));
  const none = await world(t, { oom: 'always' }, { free: 11 }, { ownFiles: true, sizeB: 25 * GB });
  await none.lm.settings({ useSsd: true });
  await assert.rejects(none.lm.ensure('own:b', { who: 'window' }), (e) => e.message === "This model didn't start, even with the SSD; close other apps or choose a smaller model.");
  assert.equal(none.starts().length, 2);
  assert.ok(none.starts().every((a) => SSD.every((f) => has(a, f))));
});

test('a sharing setting the model program refuses: once more the ordinary way in memory only, said once; with the SSD in use there is no retry without it', async (t) => {
  const { lm, starts, hasNone } = await world(t, { oom: '0' }, { free: 11 }, { ownFiles: true, fileB: EXPERTS, env: { FAKE_LLAMA_REJECT: '--cpu-moe' } });
  await lm.settings({ modelShare: 'experts' });
  await lm.ensure('own:b', { who: 'window' });
  assert.equal(starts().length, 2);
  assert.ok(hasNone(starts()[1]) && !has(starts()[1], '--cpu-moe'));
  assert.match((await lm.status()).running.note, /memory settings didn't work/);
  const ssd = await world(t, { oom: '0' }, { free: 11 }, { ownFiles: true, sizeB: 25 * GB, env: { FAKE_LLAMA_REJECT: '--no-repack' } });
  await ssd.lm.settings({ useSsd: true });
  await assert.rejects(ssd.lm.ensure('own:b', { who: 'window' }), /even with the SSD/);
  assert.equal(ssd.starts().length, 1);
  assert.equal((await ssd.lm.status()).running, null);
});

test('with the SSD on, the weights do not count as needed memory, the context does, and a file over twice the memory is refused', () => {
  const model = { size: 40 * GB, kvBytesPerToken: 100_000, nativeCtx: 32768, tools: true };
  const pc = { freeRam: 12 * GB, freeVram: null, freeCommit: 30 * GB, gpu: false };
  const fits = chooseSsdContext(model, pc, { fileSize: 30 * GB, totalRam: 16 * GB });
  assert.notEqual(fits.fit.result, 'too-big');
  const over = chooseSsdContext(model, pc, { fileSize: 33 * GB, totalRam: 16 * GB });
  assert.deepEqual([over.fit.result, over.fit.text], ['too-big', SSD_CAP_WORDS]);
  assert.equal(chooseSsdContext(model, { ...pc, freeRam: 1 * GB }, { fileSize: 30 * GB, totalRam: 16 * GB }).fit.result, 'too-big');
  assert.equal(chooseSsdContext(model, { ...pc, freeCommit: 1 * GB }, { fileSize: 30 * GB, totalRam: 16 * GB }).fit.reason, 'commit');
});

test('with a setting on: Stop during a slow start ends it with one start only; a start Bunny makes by itself uses neither setting; a runtime that dies is started again', async (t) => {
  const slow = await world(t, { first: 'SLOW:4000', oom: '0' });
  await slow.lm.settings({ useSsd: true, modelShare: 'layers' });
  const p = slow.lm.ensure('big', { who: 'window' }).catch((e) => e);
  await new Promise((r) => setTimeout(r, 900)); await slow.lm.stopNow();
  assert.ok((await p) instanceof Error);
  assert.equal(slow.starts().length, 1);
  assert.equal((await slow.lm.status()).running, null);

  const { lm, starts } = await world(t, { oom: '0' });
  await lm.settings({ useSsd: true, modelShare: 'layers' });
  const run = await lm.ensure('big', { who: 'window', byItself: true });
  assert.ok(has(starts()[0], '-ngl') && !SSD.some((flag) => has(starts()[0], flag)));
  process.kill(run.pid);
  await until(async () => (await lm.status()).running === null);
  await lm.ensure('big', { who: 'window' });
  assert.equal(starts().length, 2);
});

test('a model that only fits with the SSD starts for the person\'s own choice, not by itself; the argument check refuses every forbidden spelling', async (t) => {
  const { lm, starts } = await world(t, { oom: '0' }, { free: 11 }, { ownFiles: true, sizeB: 25 * GB });
  await lm.settings({ useSsd: true });
  await assert.rejects(lm.ensure('own:b', { who: 'window', byItself: true }), (e) => e.code === 'local.memory');
  assert.equal(starts().length, 0);
  await lm.ensure('own:b', { who: 'window' });
  assert.ok(has(starts()[0], '--no-repack'));
  const ok = buildArgv({ model: 'm', port: 1, keyFile: 'k', ctx: 8192 });
  for (const flag of FORBIDDEN_FLAGS) assert.throws(() => checkArgv([...ok, flag]), undefined, flag);
});

test('a model file whose size cannot be read is not started from the SSD', async (t) => {
  const { lm, starts, dir } = await world(t, { oom: '0' }, { free: 11 }, { ownFiles: true, sizeB: 25 * GB });
  await lm.settings({ useSsd: true });
  await rm(join(dir, 'own-b.gguf'));
  await assert.rejects(lm.ensure('own:b', { who: 'window' }), (e) => e.message === "Bunny couldn't read the model file, so it didn't start it.");
  assert.equal(starts().length, 0);
});
