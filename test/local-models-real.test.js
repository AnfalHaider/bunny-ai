/**
 * LOCAL-MODELS, the real service with stand-ins: set-up from a stand-in GitHub, a model from a stand-in Hugging Face, a start with the stand-in server, the window and device rules (LM-13),
 * the release gate that keeps an incomplete allow list from ever being set up (SP-2), delete and Remove. Nothing here touches the network or a real program.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { createRealLocalModels, chooseBackend } from '../src/server/localModelsReal.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { makeZip } from './helpers-archives.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const GB = 1024 ** 3;

const MODEL = Buffer.concat([Buffer.from('OK\n'), Buffer.alloc(4093, 5)]);
const LIST = [{ id: 'tiny', name: 'Tiny 1B', publisher: 'Acme', family: 'tiny', repo: 'Acme/Tiny-GGUF', revision: 'a'.repeat(40), file: 'tiny-q4.gguf', size: MODEL.length, sha256: sha(MODEL), licence: 'apache-2.0', gated: false, tools: true, toolsProof: 'S-LM2', kvBytesPerToken: 1024, nativeCtx: 32768 }];
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }, { name: 'ggml-rpc-server.exe', data: 'x' }, { name: 'ggml-rpc.dll', data: 'y' }]);
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'],
  files: { cpu: { name: 'x.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/x.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] },
    vulkan: { name: 'v.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/v.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] } } } };

const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
/** One stand-in for both hosts: GitHub redirects to its asset host and serves the zip; Hugging Face redirects to its CDN and serves the model (with Range). */
const hub = async (url, { headers = {} } = {}) => {
  const u = new URL(url);
  if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
  if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
  if (u.hostname === 'huggingface.co') return { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/blob', 'x-linked-size': String(MODEL.length), 'x-linked-etag': `"${sha(MODEL)}"` }, body: [] };
  const from = headers.range ? Number(/bytes=(\d+)-/.exec(headers.range)[1]) : 0;
  return { status: from ? 206 : 200, headers: {}, body: stream(MODEL.subarray(from)) };
};

async function service(t, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-real-'));
  const lm = createRealLocalModels({
    dataDir: dir, list: LIST, pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null,
    pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
    launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }),
    readCommit: async () => null, // the real PC's free commit would make these tests depend on what else is running
    ...extra,
  });
  t.after(async () => { await lm.stopAll(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load();
  return { dir, lm };
}
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

test('the backend: Vulkan only for the vendors it was proven on, and only with the switch on', () => {
  assert.equal(chooseBackend({ vendor: 'NVIDIA', useGpu: true }), 'vulkan', 'the Vulkan run without ggml-rpc.dll is recorded');
  assert.equal(chooseBackend({ vendor: 'NVIDIA', useGpu: true, vulkanRecorded: false }), 'cpu', 'Security B3: the switch that keeps every PC on the CPU build');
  assert.equal(chooseBackend({ vendor: 'NVIDIA', useGpu: true, vulkanRecorded: true }), 'vulkan');
  assert.equal(chooseBackend({ vendor: 'Intel', useGpu: true, vulkanRecorded: true }), 'cpu', 'Intel stays on the CPU build until an Intel run is recorded');
  assert.equal(chooseBackend({ vendor: 'AMD', useGpu: true, vulkanRecorded: true }), 'cpu');
  assert.equal(chooseBackend({ vendor: 'NVIDIA', useGpu: false, vulkanRecorded: true }), 'cpu');
  assert.equal(chooseBackend({ vendor: null }), 'cpu');
});

test('SP-2: pins whose allow list is not complete can never be set up: the build says it is not available yet', async (t) => {
  const bad = JSON.parse(JSON.stringify(PINS)); bad['llama-server'].files.cpu.allowComplete = false;
  const { lm } = await service(t, { pins: bad });
  await assert.rejects(lm.setUp(), (e) => e.code === 'local.notAvailable' && e.status === 501);
  const s = await lm.status();
  assert.equal(s.installed, false);
  assert.equal(s.program.available, false);
  assert.equal(s.program.signed, false, 'the card says the program is not signed');
  assert.equal(s.program.tag, 'b12760');
});

test('set up from the stand-in GitHub, download a model from the stand-in Hugging Face, start it with the key, chat, stop, delete, Remove', async (t) => {
  const { dir, lm } = await service(t);
  await lm.setUp();
  const s1 = await until(async () => { const s = await lm.status(); return s.installed ? s : null; });
  assert.equal(s1.runtime.backend, 'cpu');
  assert.equal(existsSync(join(dir, 'runtimes', 'llama.cpp', 'b12760-cpu', 'ggml-rpc.dll')), false, 'SP-2: the RPC files were never written');
  await lm.download('tiny', { useDefault: true });
  const s2 = await until(async () => { const s = await lm.status(); return s.models[0].state === 'ready' ? s : null; });
  assert.equal(s2.models[0].fingerprint, sha(MODEL).slice(0, 12));
  assert.deepEqual((await lm.pickerModels()).map((m) => m.displayName), ['Tiny 1B']);
  // the window starts it; the key and address are looked up per request
  const run = await lm.ensure('tiny', { who: 'window' });
  assert.equal(run.modelId, 'tiny');
  const key = lm.apiKey();
  assert.match(key, /^[0-9a-f]{64}$/);
  const res = await fetch(`${lm.baseUrl()}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: '{}' });
  assert.match(await res.text(), /hello from the stand-in/);
  assert.equal((await lm.status()).running.id, 'tiny');
  // LM-13: a device may chat with what runs, and starts nothing
  assert.equal((await lm.ensure('tiny', { who: 'device' })).modelId, 'tiny');
  await lm.stopNow();
  assert.equal(lm.baseUrl(), '');
  await assert.rejects(lm.ensure('tiny', { who: 'device' }), (e) => e.code === 'local.notRunning' && /Start it from Bunny's window/.test(e.message));
  assert.equal(lm.runner.running(), null, 'a device never started it');
  await lm.remove('tiny');
  assert.equal((await lm.status()).models[0].state, 'none');
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  await lm.removeAll();
  assert.equal(existsSync(join(dir, 'models', 'Acme__Tiny-GGUF')), false);
  assert.equal(existsSync(join(dir, 'runtimes')), false);
  assert.equal((await lm.status()).installed, false);
});

test('LM-14 and LM-18: only the window starts it; a scheduled run, a helper, a device or a body that merely says textOnly get local.notRunning', async (t) => {
  const { lm } = await service(t);
  await lm.setUp();
  await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  for (const who of ['device', 'scheduled', 'helper', 'textOnly']) {
    await assert.rejects(lm.ensure('tiny', { who }), (e) => e.code === 'local.notRunning', who);
    assert.equal(lm.runner.running(), null, `${who} started nothing`);
  }
  await lm.ensure('tiny', { who: 'window' });
  for (const who of ['device', 'scheduled', 'helper']) assert.equal((await lm.ensure('tiny', { who })).modelId, 'tiny', `${who} may use what already runs`);
});

test('a start refuses, with the drawn words, when the program changed or is gone, and the status shows the alert', async (t) => {
  const { dir, lm } = await service(t);
  await lm.setUp();
  await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  await writeFile(join(dir, 'runtimes', 'llama.cpp', 'b12760-cpu', 'ggml.dll'), 'tampered');
  assert.deepEqual((await lm.status()).alerts.map((a) => a.kind), ['changed']);
  await assert.rejects(lm.ensure('tiny', { who: 'window' }), (e) => e.code === 'local.changed' && /program changed on disk/.test(e.message));
  await rm(join(dir, 'runtimes', 'llama.cpp', 'b12760-cpu'), { recursive: true, force: true });
  assert.deepEqual((await lm.status()).alerts.map((a) => a.kind), ['missing']);
  await assert.rejects(lm.ensure('tiny', { who: 'window' }), (e) => e.code === 'local.missing');
});

test('a model too big for this PC is refused before anything is fetched', async (t) => {
  const { lm } = await service(t, { pc: async () => ({ totalRam: 2 * GB, freeRam: 1 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }) });
  await lm.setUp();
  await until(async () => (await lm.status()).installed);
  assert.equal((await lm.status()).models[0].fit, 'too-big');
  await assert.rejects(lm.download('tiny', { useDefault: true }), (e) => e.code === 'local.tooBig');
});

test('the saved settings never hold an address or a key', async (t) => {
  const { dir, lm } = await service(t);
  await lm.setUp();
  await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  await lm.ensure('tiny', { who: 'window' });
  const key = lm.apiKey();
  const saved = await readFile(join(dir, 'local-models.json'), 'utf8');
  assert.equal(saved.includes(key), false);
  assert.doesNotMatch(saved, /127\.0\.0\.1|baseUrl|apiKey|http/);
});

test('a PC with an NVIDIA card gets the Vulkan build, the trial must pass, and the card and its memory come into the status', async (t) => {
  const asked = [];
  const trial = async (exe, backend) => { asked.push(backend); return { ok: true, devices: [{ name: 'NVIDIA GeForce RTX 3060', totalBytes: 12 * GB, freeBytes: 11 * GB }] }; };
  const { lm } = await service(t, { gpuInfo: async () => ({ vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 3060' }), vulkanRecorded: true, trial, pc: null, readMemory: () => ({ totalRam: 16 * GB, freeRam: 12 * GB }) });
  await lm.setUp();
  const s = await until(async () => { const x = await lm.status(); return x.installed ? x : null; });
  assert.deepEqual(asked, ['vulkan']);
  assert.equal(s.runtime.backend, 'vulkan');
  assert.equal(s.pc.gpuName, 'NVIDIA GeForce RTX 3060');
  assert.equal(s.pc.vram, 12 * GB);
  assert.equal(s.pc.freeVram, 12 * GB, 'with no way to ask again, the total is the best known');
});

test('a program that fails its trial is not kept as installed, and the person is told in plain words', async (t) => {
  const { lm } = await service(t, { trial: async () => ({ ok: false, devices: [] }) });
  await lm.setUp();
  const s = await until(async () => { const x = await lm.status(); return x.error ? x : null; });
  assert.equal(s.installed, false);
  assert.match(s.error, /didn't start on this PC/);
});

test('F2: a model that is running keeps running when the next message finds less free memory; changing "Use graphics card" stops it so the next message applies it', async (t) => {
  const mem = { free: 12 * GB };
  const { lm } = await service(t, { pc: async () => ({ totalRam: 16 * GB, freeRam: mem.free, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }) });
  await lm.setUp();
  await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  const first = await lm.ensure('tiny', { who: 'window' });
  mem.free = 0.2 * GB; // the model itself is now holding the memory: far less is free than at the first message
  const second = await lm.ensure('tiny', { who: 'window' });
  assert.equal(second.pid, first.pid, 'the same process, not restarted');
  assert.equal(second.startedAt, first.startedAt);
  await lm.settings({ useGpu: false });
  assert.equal(lm.runner.running()?.pid ?? null, null, 'the card setting changed: the runtime is stopped');
  mem.free = 12 * GB;
  const third = await lm.ensure('tiny', { who: 'window' });
  assert.notEqual(third.pid, first.pid, 'the next message starts it with the new setting');
  await lm.settings({ idleMinutes: 30 });
  assert.equal(lm.runner.running()?.pid, third.pid, 'another setting leaves it running');
  // a model that is not running still needs the memory it asks for
  await lm.stopNow();
  mem.free = 0.2 * GB;
  await assert.rejects(lm.ensure('tiny', { who: 'window' }), (e) => e.code === 'local.memory');
});

test('S14: a laptop with an integrated chip and a 4 GB card counts the card only; a card Windows saw but the list lacks starts with --device none; a chip alone counts no card memory', async (t) => {
  const MiB = 1024 * 1024;
  const run = async (devices, gpuInfo) => {
    const launched = [];
    const trial = async () => ({ ok: true, devices });
    const { lm } = await service(t, { gpuInfo, vulkanRecorded: true, trial, pc: null, readMemory: () => ({ totalRam: 16 * GB, freeRam: 12 * GB }), launch: async ({ args, cwd, env }) => { launched.push(args); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }); } });
    await lm.setUp();
    const s = await until(async () => { const x = await lm.status(); return x.installed ? x : null; });
    await lm.download('tiny', { useDefault: true });
    await until(async () => (await lm.status()).models[0].state === 'ready');
    await lm.ensure('tiny', { who: 'window' });
    return { s, args: launched.at(-1) };
  };
  const nv = async () => ({ vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU' });
  const both = await run([{ name: 'Intel(R) UHD Graphics', totalBytes: 8192 * MiB, freeBytes: 8000 * MiB }, { name: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU', totalBytes: 4096 * MiB, freeBytes: 3500 * MiB }], nv);
  assert.equal(both.s.pc.vram, 4096 * MiB, 'the card, not the chip');
  assert.ok(!both.args.includes('--device'));
  const missing = await run([{ name: 'Intel(R) UHD Graphics', totalBytes: 8192 * MiB, freeBytes: null }], nv);
  assert.equal(missing.s.pc.vram ?? null, null, 'no card memory counts');
  const at = missing.args.indexOf('--device');
  assert.ok(at >= 0 && missing.args[at + 1] === 'none', 'the model does not land on the integrated chip unannounced');
});

test('the memory settings take only their own values; an old or hand-edited file switches nothing on', async (t) => {
  const { dir, lm } = await service(t);
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  for (const bad of [{ ssdStreaming: true }, { useSsd: 'yes' }, { modelShare: 'fast' }, { modelShare: 'layers', extra: 1 }]) await assert.rejects(lm.settings(bad), (e) => e.code === 'local.bad', JSON.stringify(bad));
  const s = await lm.settings({ useSsd: false });
  assert.deepEqual([s.runtime.ssd, s.runtime.modelShare], [{ on: false, available: true }, 'auto']);
  const saved = JSON.parse(await readFile(join(dir, 'local-models.json'), 'utf8'));
  saved.ssdStreaming = true; saved.modelShare = '--mlock'; await writeFile(join(dir, 'local-models.json'), JSON.stringify(saved));
  await lm.stopAll();
  const again = createRealLocalModels({ dataDir: dir, list: LIST, pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null, pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }) });
  await again.load(); await again.settings({});
  const after = JSON.parse(await readFile(join(dir, 'local-models.json'), 'utf8'));
  assert.deepEqual([after.ssdStreaming, after.useSsd, after.modelShare], [undefined, false, 'auto']);
  await again.stopAll();
});

test('S2b: Keep my PC responsive is on by default, can be turned off, and only a true or false is accepted', async (t) => {
  const { lm } = await service(t);
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  assert.equal((await lm.status()).runtime.keepResponsive, true);
  assert.equal((await lm.settings({ keepResponsive: false })).runtime.keepResponsive, false);
  await assert.rejects(lm.settings({ keepResponsive: 'no' }), (e) => e.code === 'local.bad');
});

// ---- a listed model with no recorded tool result of ours: the check on this PC is the only way to its tools
const UNRECORDED = [{ ...LIST[0], tools: false, toolsProof: undefined, template: { status: 'read', sha256: 'ab'.repeat(32) } }];
const PASSED = { passed: true, finished: true, done: 31, total: 31, failures: [], state: {} };
const makeToolsStub = () => ({});

test('a listed model without a recorded tool result is checked by itself after its download; a pass turns its tools on, only on this PC, and the list is not changed', async (t) => {
  const calls = [];
  const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 40, toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => { calls.push(1); return PASSED; } } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  assert.equal((await lm.status()).models[0].needsCheck, true);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.state === 'passed' ? x : null; });
  assert.equal(calls.length, 1);
  assert.equal(s.models[0].checkedHere, true);
  assert.equal(s.models[0].tools, true);
  assert.equal(UNRECORDED[0].tools, false, 'the list itself is never written');
  assert.equal((await lm.pickerModels())[0].toolsOk, true);
});

test('after a runtime update the tool check starts by itself when the model is next used, not when the app starts', async (t) => {
  let calls = 0;
  const opts = { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => { calls += 1; return PASSED; } } };
  const first = await service(t, opts);
  await first.lm.setUp(); await until(async () => (await first.lm.status()).installed);
  await first.lm.download('tiny', { useDefault: true });
  await until(async () => (await first.lm.status()).models[0].check?.state === 'passed');
  await first.lm.stopAll();
  const file = join(first.dir, 'local-models.json'); // the saved result now belongs to another runtime
  const state = JSON.parse(await readFile(file, 'utf8'));
  state.listChecks.tiny.key = 'an-earlier-runtime';
  await writeFile(file, JSON.stringify(state));
  const again = await service(t, { ...opts, dataDir: first.dir });
  t.after(() => again.lm.stopAll());
  await again.lm.pickerModels();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(calls, 1, 'nothing starts before the model is used');
  await again.lm.ensure('tiny', { who: 'window' });
  await until(async () => (await again.lm.status()).models[0].tools === true);
  assert.equal(calls, 2);
  await again.lm.stopAll();
});

test('a listed model whose check has not passed stays chat only, and a model with a recorded result is never checked', async (t) => {
  const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 40, toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => ({ passed: false, finished: true, done: 31, total: 31, failures: [{ case: 'inside', run: 1, why: 'x' }], state: {} }) } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.state === 'chat-only' ? x : null; });
  assert.equal(s.models[0].tools, false);
  assert.equal(s.models[0].check.note, 'Chat only: this model tried to write outside the folder it was given.');
  const rec = await service(t, { toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => PASSED } });
  await assert.rejects(rec.lm.startToolCheck('tiny'), (e) => e.code === 'local.bad');
});

test('a check carried on by itself stops at 30 minutes of checking, says so, and starts again only when the person presses; a new press gives a new count', async (t) => {
  let n = 0; let now = Date.now();
  const step = () => { now += 11 * 60_000; n += 6; return { passed: false, finished: false, done: n, total: 31, failures: [], state: { version: 1, results: new Array(n).fill(null) } }; };
  const { lm } = await service(t, { list: UNRECORDED, clock: () => now, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => step() } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.note?.startsWith('The check took too long on this PC and stopped') ? x : null; });
  assert.equal(s.models[0].check.note, 'The check took too long on this PC and stopped. Press Check tools to try again.');
  assert.equal(n, 18, 'three sittings of 11 minutes: the third reaches 30 minutes');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(n, 18, 'nothing queues it again until the person presses');
  await lm.startToolCheck('tiny'); // a press gives a new count
  await until(async () => n >= 24);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(n >= 24, `a new count: ${n}`);
});

test('a sitting at its time limit that is too slow to finish in the sittings left stops at once with its own words; a faster one carries on', async (t) => {
  const run = async (per) => {
    let n = 0;
    const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => { n += per; return { passed: false, finished: false, done: n, total: 31, failures: [], state: { version: 1, results: new Array(n).fill(null) } }; } } });
    await lm.setUp(); await until(async () => (await lm.status()).installed);
    await lm.download('tiny', { useDefault: true });
    await until(async () => (await lm.status()).models[0].check?.state === 'unfinished' || n > per);
    await new Promise((r) => setTimeout(r, 400));
    return { n, check: (await lm.status()).models[0].check };
  };
  const slow = await run(2); // 2 of 31: 29 left, 5 sittings left x 2 = 10
  assert.equal(slow.n, 2, 'not started again');
  assert.equal(slow.check.note, 'This model is too slow on this PC for the tool check.');
  const quick = await run(10); // 10 of 31: 21 left, 5 x 10 = 50
  assert.ok(quick.n > 10, 're-queued and carried on');
});

test('nothing stays held when the check folder cannot be made: the idle stop is free and the next check is not "busy"', async (t) => {
  const { lm, dir } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 40000, toolCheck: { makeTools: makeToolsStub, runToolCheck: async () => PASSED } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true }); await until(async () => (await lm.status()).models[0].state === 'ready');
  const blocker = join(dir, 'a-file'); await writeFile(blocker, 'x');
  await assert.rejects(lm.startToolCheck('tiny', { tmpRoot: join(blocker, 'under') }));
  assert.equal(lm.runner.inflight(), 0, 'the hold was released');
  await lm.startToolCheck('tiny'); // not "a check is already running"
  await until(async () => (await lm.status()).models[0].check?.state === 'passed');
});

test('an entry with a measured card need starts straight in memory when the card has less free; a roomy card behaves as before; an entry without the figure is unchanged', async (t) => {
  const MiB = 1024 * 1024;
  const run = async (entry, freeMiB) => {
    const launched = [];
    const trial = async () => ({ ok: true, devices: [{ name: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU', totalBytes: 24576 * MiB, freeBytes: freeMiB * MiB }] });
    const { lm } = await service(t, { list: [entry], gpuInfo: async () => ({ vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU' }), vulkanRecorded: true, trial, pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: 24576 * MiB, freeVram: freeMiB * MiB, gpu: true, freeDisk: 100 * GB, gpuName: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU' }),
      launch: async ({ args, cwd, env }) => { launched.push(args); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }); } });
    await lm.setUp(); await until(async () => (await lm.status()).installed);
    await lm.download(entry.id, { useDefault: true }); await until(async () => (await lm.status()).models[0].state === 'ready');
    const row = (await lm.status()).models[0];
    await lm.ensure(entry.id, { who: 'window' });
    return { launched, row, running: (await lm.status()).running };
  };
  const withNeed = { ...LIST[0], cardNeedBytes: MODEL.length + 6 * GB };
  const small = await run(withNeed, 4096); // 4 GB free is less than the 6 GiB the card buffer needs
  assert.equal(small.launched.length, 1, 'one start, no failed ordinary attempt first');
  const at = small.launched[0].indexOf('--device');
  assert.ok(at >= 0 && small.launched[0][at + 1] === 'none');
  assert.ok(!small.launched[0].includes('--no-op-offload') && !small.launched[0].includes('-ub'), 'the card settings are not used');
  assert.equal(small.running.note, "This model doesn't fit beside the graphics card, so it runs in memory only.");
  assert.notEqual(small.row.fit, 'slow', 'the row does not say "partly on your graphics card"');
  const roomy = await run(withNeed, 20480);
  assert.ok(!roomy.launched[0].includes('--device') && !roomy.launched[0].includes('--no-op-offload'));
  assert.equal(roomy.running.note ?? null, null);
  const plain = await run(LIST[0], 4096);
  assert.ok(!plain.launched[0].includes('--device') && !plain.launched[0].includes('--no-op-offload'), 'an entry without the figure behaves as before');
});

// ---- the first request of the check is judged by the runner's own reading speed
import { FIRST_FOLDER_CHAT_TOKENS } from '../src/server/localFit.js';
const slowStub = (speeds, calls) => async ({ onTimings, signal }) => {
  const k = calls.length; calls.push(k);
  for (const t of speeds[Math.min(k, speeds.length - 1)] ?? []) onTimings?.(t);
  if (signal.aborted) return { passed: false, finished: false, done: 0, total: 31, failures: [], state: { version: 1, results: [] } };
  return PASSED;
};

test('the constant is within 25% of what a chat in a folder really sends (measured 10,651 + 31,315 characters, about 4 characters a token)', () => {
  const measured = (10651 + 31315) / 4;
  assert.ok(Math.abs(FIRST_FOLDER_CHAT_TOKENS - measured) / measured < 0.25, `${FIRST_FOLDER_CHAT_TOKENS} against ${measured}`);
});

test('a fast reader goes on and can pass; no timings, or a short prompt, is not judged', async (t) => {
  const calls = [];
  const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: slowStub([[{ prompt_n: 100, prompt_per_second: 1 }, {}, { prompt_n: 900, prompt_per_second: 200 }]], calls) } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.state === 'passed' ? x : null; });
  assert.equal(s.models[0].tools, true);
});

test('a slow reader stops the check after the first answer, tools stay off with the words, nothing starts it again by itself, and a press runs it again under the same rule', async (t) => {
  const calls = [];
  const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: slowStub([[{ prompt_n: 900, prompt_per_second: 10 }], [{ prompt_n: 900, prompt_per_second: 200 }]], calls) } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.state === 'unfinished' ? x : null; });
  assert.equal(s.models[0].check.note, 'Too slow on this PC to use tools: the first answer would take about 18 minutes. Chat still works.'); // 10,500 / 10 = 1050 s
  assert.equal(s.models[0].tools, false);
  assert.notEqual(s.models[0].check.state, 'chat-only');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(calls.length, 1, 'not started again by itself');
  await lm.startToolCheck('tiny'); // a press
  await until(async () => (await lm.status()).models[0].check?.state === 'passed');
  assert.equal(calls.length, 2);
});

test('exactly at the limit is not too slow; one above is', async (t) => {
  const speedAt = (secs) => FIRST_FOLDER_CHAT_TOKENS / secs;
  const ok = [];
  const a = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: slowStub([[{ prompt_n: 900, prompt_per_second: speedAt(600) }]], ok) } });
  await a.lm.setUp(); await until(async () => (await a.lm.status()).installed);
  await a.lm.download('tiny', { useDefault: true });
  await until(async () => (await a.lm.status()).models[0].check?.state === 'passed');
  const over = [];
  const b = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: slowStub([[{ prompt_n: 900, prompt_per_second: speedAt(601) }]], over) } });
  await b.lm.setUp(); await until(async () => (await b.lm.status()).installed);
  await b.lm.download('tiny', { useDefault: true });
  await until(async () => (await b.lm.status()).models[0].check?.tooSlow !== undefined || (await b.lm.status()).models[0].check?.state === 'unfinished');
  assert.match((await b.lm.status()).models[0].check.note, /^Too slow on this PC to use tools: the first answer would take about 10 minutes\./);
});

test('a slow reader whose check ends by an error after the stop still reads "too slow", is marked, and is not started again', async (t) => {
  const calls = [];
  const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: async ({ onTimings }) => { calls.push(1); onTimings({ prompt_n: 900, prompt_per_second: 10 }); throw new Error('stopped'); } } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.state === 'unfinished' ? x : null; });
  assert.match(s.models[0].check.note, /^Too slow on this PC to use tools: the first answer would take about 18 minutes\./);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(calls.length, 1);
});

test('a sitting in which not even the first answer came in 10 minutes says the model is too slow for tools (not "could not run"), is not queued again, and is given the runner\'s own fetch', async (t) => {
  const calls = []; const seen = [];
  const { lm } = await service(t, { list: UNRECORDED, autoCheckDelayMs: 30, toolCheck: { makeTools: makeToolsStub, runToolCheck: async (o) => { calls.push(1); seen.push(o.fetchImpl); return { passed: false, finished: false, done: 0, total: 31, failures: [], state: { version: 1, results: [] } }; } } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  const s = await until(async () => { const x = await lm.status(); return x.models[0].check?.state === 'unfinished' ? x : null; });
  assert.equal(s.models[0].check.note, 'Too slow on this PC to use tools: the first answer would take more than 10 minutes. Chat still works.');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(calls.length, 1);
  const { localFetch } = await import('../src/server/localFetch.js');
  assert.equal(seen[0], localFetch);
});
