/**
 * A model that does not fit beside the graphics card: when the Vulkan program says the card's own memory ran out, Bunny starts it once more in memory only, remembers that for the
 * session, and says so. A second failure, or a failure that is not Vulkan's, is not retried. The program is a stand-in (test/fixtures/fake-llama-server.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { NO_CARD_WORDS } from '../src/server/localFit.js';
import { makeZip } from './helpers-archives.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const GB = 1024 ** 3;
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const asset = (name) => ({ name, url: `https://github.com/ggml-org/llama.cpp/releases/download/b12760/${name}`, size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] });
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: asset('c.zip'), vulkan: asset('v.zip') } } };
const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

async function world(t, { first = 'OK', oom = '1' } = {}) {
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
  const lm = createRealLocalModels({
    dataDir: dir, list: LIST, pins: PINS, fetchImpl: hub, gpuInfo: async () => ({ vendor: 'NVIDIA', name: 'NVIDIA GeForce RTX 3060' }), vulkanRecorded: true,
    trial: async () => ({ ok: true, devices: [{ name: 'NVIDIA GeForce RTX 3060', totalBytes: 12 * GB, freeBytes: 11 * GB }] }),
    pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: 12 * GB, freeVram: 11 * GB, freeCommit: 30 * GB, gpu: true, freeDisk: 100 * GB, gpuName: 'NVIDIA GeForce RTX 3060' }),
    launch: async ({ args, cwd, env }) => { argvs.push(args); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH, FAKE_LLAMA_VULKAN_OOM: oom } }); },
  });
  t.after(async () => { await lm.stopAll(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load(); await lm.setUp(); await until(async () => (await lm.status()).installed);
  assert.equal((await lm.status()).runtime.backend, 'vulkan');
  await lm.download('big', { useDefault: true });
  await until(async () => (await lm.status()).models[0].state === 'ready');
  const starts = () => argvs.filter((a) => a.includes('-m'));
  const hasNone = (a) => a.includes('--device') && a[a.indexOf('--device') + 1] === 'none';
  const log = async () => { await new Promise((r) => setTimeout(r, 200)); return readFile(join(dir, 'logs', 'local-model.log'), 'utf8').catch(() => ''); };
  return { lm, starts, hasNone, log };
}

test('the card\'s own memory ran out: one more start in memory only; the model is remembered for the session and starts that way at once; the person is told', async (t) => {
  const { lm, starts, hasNone, log } = await world(t);
  const run = await lm.ensure('big', { who: 'window' });
  assert.ok(run.pid);
  assert.equal(starts().length, 2, 'the first start failed, the second loaded');
  assert.equal(hasNone(starts()[0]), false); assert.equal(hasNone(starts()[1]), true);
  assert.equal((await lm.status()).running.note, NO_CARD_WORDS);
  const text = await log();
  assert.match(text, /start-failed/); assert.match(text, /retry=no-card/);
  await lm.stopNow();
  await lm.ensure('big', { who: 'window' });
  assert.equal(starts().length, 3, 'one start, no second wait');
  assert.equal(hasNone(starts()[2]), true);
});

test('both starts fail: the person gets the memory words and there is no third start', async (t) => {
  const { lm, starts } = await world(t, { oom: 'always' });
  await assert.rejects(lm.ensure('big', { who: 'window' }), (e) => e.code === 'local.memory' && /not enough memory/i.test(e.message));
  assert.equal(starts().length, 2);
  assert.equal((await lm.status()).running, null);
});

test('a failure that is not the graphics card\'s memory is not retried', async (t) => {
  const { lm, starts } = await world(t, { first: 'OOM', oom: '0' });
  await assert.rejects(lm.ensure('big', { who: 'window' }), (e) => e.code === 'local.memory');
  assert.equal(starts().length, 1);
});
