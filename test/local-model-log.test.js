/**
 * F5: a small diagnosis file for local models: <data>/logs/local-model.log, the last 200 lines, one line per start, start failure, unexpected exit and failed call.
 * Facts only (time, model id, size, context, card on or off, fit result, free memory, time to start, error code, HTTP status): never the prompt, a reply, the server's own output, a key or a folder path.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { createLocalLog, LOCAL_LOG_LINES } from '../src/server/localLog.js';
import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { trackLocalCalls } from '../src/server/localCalls.js';
import { makeZip } from './helpers-archives.js';

const GB = 1024 ** 3;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const MODEL = Buffer.concat([Buffer.from('OK\n'), Buffer.alloc(4093, 5)]);
const MARK = ['PROMPT', 'MARKER', '4471'].join('-'); // built from pieces so the file reads as a plain test word
const SERVER_MARK = ['SERVER', 'WORDS', '9902'].join('-');
const FOLDER = 'C:\\Users\\someone\\Documents\\private-folder';

const tmp = async (t, cleanUp = true) => { const dir = await mkdtemp(join(tmpdir(), 'bunny-log-')); if (cleanUp) t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })); return dir; };
const read = async (dir) => (await readFile(join(dir, 'logs', 'local-model.log'), 'utf8').catch(() => '')).split('\n').filter(Boolean);

test('F5: a line has the facts asked for; only known fields are kept, and a value that is a path, a sentence or a long text is not written', async (t) => {
  const dir = await tmp(t);
  const log = createLocalLog({ dataDir: dir, clock: () => Date.UTC(2026, 11, 29, 3, 0, 0) });
  await log.add({ kind: 'start', model: 'gemma-4-e4b', size: 6249794528, ctx: 16384, gpu: false, fit: 'fits', freeRam: 12 * GB, freeVram: 3.6 * GB, ms: 4200, prompt: MARK, stderr: SERVER_MARK, path: FOLDER, code: FOLDER, status: 'x y z', note: SERVER_MARK });
  const lines = await read(dir);
  assert.equal(lines.length, 1);
  const line = lines[0];
  assert.match(line, /^2026-12-29T03:00:00\.000Z start /);
  for (const part of ['model=gemma-4-e4b', 'size=6249794528', 'ctx=16384', 'gpu=off', 'fit=fits', 'ram=12.0GB', 'vram=3.6GB', 'ms=4200']) assert.ok(line.includes(part), `${part} in ${line}`);
  for (const bad of [MARK, SERVER_MARK, 'private-folder', 'Users', '\\']) assert.ok(!line.includes(bad), `${bad} must not be in ${line}`);
});

test('F5: only the last 200 lines are kept', async (t) => {
  const dir = await tmp(t);
  const log = createLocalLog({ dataDir: dir });
  for (let i = 0; i < LOCAL_LOG_LINES + 25; i += 1) await log.add({ kind: 'call', model: `m${i}`, status: 400 });
  const lines = await read(dir);
  assert.equal(lines.length, LOCAL_LOG_LINES);
  assert.ok(lines.at(-1).includes(`model=m${LOCAL_LOG_LINES + 24}`));
  assert.ok(!lines.some((l) => l.includes('model=m0 ')));
});

test('F5: a log that cannot be written never breaks a start or a call', async (t) => {
  const dir = await tmp(t);
  const log = createLocalLog({ dataDir: join(dir, 'a\0bad') });
  await assert.doesNotReject(log.add({ kind: 'start', model: 'x' }));
});

const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }, { name: 'ggml-rpc-server.exe', data: 'x' }, { name: 'ggml-rpc.dll', data: 'y' }]);
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'],
  files: { cpu: { name: 'x.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/x.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] },
    vulkan: { name: 'v.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/v.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] } } } };
const LIST = [{ id: 'tiny', name: 'Tiny 1B', publisher: 'Acme', family: 'tiny', repo: 'Acme/Tiny-GGUF', revision: 'a'.repeat(40), file: 'tiny-q4.gguf', size: MODEL.length, sha256: sha(MODEL), licence: 'apache-2.0', gated: false, tools: true, toolsProof: 'S-LM2', kvBytesPerToken: 1024, nativeCtx: 32768 }];
const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
const hub = async (url) => {
  const u = new URL(url);
  if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
  if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
  if (u.hostname === 'huggingface.co') return { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/blob', 'x-linked-size': String(MODEL.length), 'x-linked-etag': `"${sha(MODEL)}"` }, body: [] };
  return { status: 200, headers: {}, body: stream(MODEL) };
};
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 60)); } };

async function ready(t, launch) {
  const dir = await tmp(t, false);
  const lm = createRealLocalModels({
    dataDir: dir, list: LIST, pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null,
    pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
    launch: launch ?? (async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } })),
  });
  t.after(async () => { await lm.stopAll(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load();
  await lm.setUp();
  await until(async () => (await lm.status()).installed);
  await lm.download('tiny', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  return { dir, lm };
}

test('F5: a start adds a line with the model, size, context, card, fit, free memory and time to start', async (t) => {
  const { dir, lm } = await ready(t);
  await lm.ensure('tiny', { who: 'window' });
  const lines = await until(async () => { const l = await read(dir); return l.some((x) => / start /.test(x)) ? l : null; });
  const line = lines.find((x) => / start /.test(x));
  for (const part of ['model=tiny', `size=${MODEL.length}`, 'ctx=32768', 'gpu=off', 'fit=fits', 'ram=12.0GB']) assert.ok(line.includes(part), `${part} in ${line}`);
  assert.match(line, / ms=\d+/);
});

test('F5: a start that fails adds a line with the error code, and nothing the server printed', async (t) => {
  const { dir, lm } = await ready(t, async () => spawnTracked(process.execPath, ['-e', `console.error('failed to allocate buffer ${SERVER_MARK} ${FOLDER.replace(/\\/g, '/')}'); process.exit(1)`], { env: { PATH: process.env.PATH } }));
  await assert.rejects(lm.ensure('tiny', { who: 'window' }));
  const lines = await until(async () => { const l = await read(dir); return l.some((x) => / start-failed /.test(x)) ? l : null; });
  const line = lines.find((x) => / start-failed /.test(x));
  assert.ok(line.includes('code=local.memory'), line);
  assert.ok(line.includes('model=tiny'));
  const whole = (await readFile(join(dir, 'logs', 'local-model.log'), 'utf8'));
  for (const bad of [SERVER_MARK, 'private-folder', 'failed to allocate']) assert.ok(!whole.includes(bad), bad);
});

test('F5: a server that stops by itself adds a line; Bunny\'s own stop does not', async (t) => {
  const { dir, lm } = await ready(t);
  const run = await lm.ensure('tiny', { who: 'window' });
  await lm.stopNow();
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!(await read(dir)).some((x) => / exited /.test(x)), 'a stop by Bunny is not an unexpected exit');
  const again = await lm.ensure('tiny', { who: 'window' });
  assert.notEqual(again.pid, run.pid);
  process.kill(again.pid);
  const lines = await until(async () => { const l = await read(dir); return l.some((x) => / exited /.test(x)) ? l : null; });
  assert.ok(lines.find((x) => / exited /.test(x)).includes('model=tiny'));
});

test('F5: a refused request adds a line with the status and no prompt, and a too-long one is told in plain words', async (t) => {
  const { dir, lm } = await ready(t);
  await lm.ensure('tiny', { who: 'window' });
  const base = lm.baseUrl();
  const refuse = (status, text) => trackLocalCalls({ streamChat: async function* () { throw Object.assign(new Error(text), { status }); }, localModels: lm });
  const messages = [{ role: 'user', content: `${MARK} please` }];
  await assert.rejects(async () => { for await (const _ of refuse(400, `request (9000 tokens) exceeds the available context size (8192) ${SERVER_MARK}`)({ baseUrl: base, model: 'tiny', messages })) { /* none */ } },
    (e) => e.code === 'local.tooLong' && e.message === "This model's memory on this PC is too small for this chat. Start a new chat, or close other apps and try again.");
  await assert.rejects(async () => { for await (const _ of refuse(500, `broken ${SERVER_MARK}`)({ baseUrl: base, model: 'tiny', messages })) { /* none */ } }, /broken/);
  const lines = await until(async () => { const l = await read(dir); return l.filter((x) => / call-failed /.test(x)).length >= 2 ? l : null; });
  const calls = lines.filter((x) => / call-failed /.test(x));
  assert.ok(calls[0].includes('status=400') && calls[0].includes('model=tiny'));
  assert.ok(calls[1].includes('status=500'));
  const whole = await readFile(join(dir, 'logs', 'local-model.log'), 'utf8');
  for (const bad of [MARK, SERVER_MARK]) assert.ok(!whole.includes(bad), bad);
});
