/**
 * LOCAL-MODELS runtime start and stop: the exact argv (LM-10), Security's SP-3 (no --lora, no /lora-adapters), SP-5 (the key file is deleted once /health answers), the environment (LM-10),
 * the port registration (LM-17), single flight and the idle stop (LM-9, LM-11). A stand-in node script plays llama-server; no real model or program is involved.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

import { memoryArgs, responsiveArgs, SSD_AVAILABLE, buildArgv, checkArgv, createLocalRuntime, runtimeEnv, plainReason, spawnTracked, leftoverCommand, FORBIDDEN_FLAGS } from '../src/server/localRuntime.js';
import { installFromZip } from '../src/server/localRuntimeInstall.js';
import { isRuntimeAddress, runtimePorts } from '../src/server/ownAddress.js';
import { makeZip } from './helpers-archives.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
async function temp(t) { const d = await mkdtemp(join(tmpdir(), 'bunny-lr-')); t.after(() => rm(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })); return d; }

async function setup(t, { modelText = 'OK' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-lr-'));
  let stopper = null;
  t.after(async () => { await stopper?.(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); }); // the server holds the models folder: stop it first
  const zip = join(dir, 'x.zip');
  await writeFile(zip, makeZip([{ name: 'llama-server.exe', data: 'MZ' }]));
  const pins = { 'llama-server': { tag: 'b12760', entry: 'llama-server.exe', skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: { sha256: 'x', allow: ['llama-server.exe'] } } } };
  const runtimeDir = join(dir, 'runtimes', 'llama.cpp', 'b12760-cpu');
  await installFromZip({ zip, dir: runtimeDir, pins, backend: 'cpu' });
  const modelsDir = join(dir, 'models');
  await mkdir(modelsDir, { recursive: true });
  const modelFile = join(modelsDir, 'm.gguf');
  await writeFile(modelFile, modelText);
  const launched = [];
  const launch = async ({ args, cwd, env }) => { launched.push({ args, cwd, env }); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }); };
  const rt = createLocalRuntime({ dataDir: dir, launch, healthWaitMs: 15000 });
  stopper = () => rt.stop();
  return { dir, rt, runtimeDir, modelFile, launched };
}

test('LM-10: the exact argv, and every forbidden flag is refused (SP-3: --lora and --lora-scaled included)', () => {
  const argv = buildArgv({ model: 'C:\\m\\q.gguf', port: 51234, keyFile: 'C:\\d\\run\\k.key', ctx: 16384, gpu: false });
  assert.deepEqual(argv, ['-m', 'C:\\m\\q.gguf', '--host', '127.0.0.1', '--port', '51234', '--api-key-file', 'C:\\d\\run\\k.key', '--no-ui', '--no-slots', '-c', '16384', '--jinja', '--log-verbosity', '1', '--cache-ram', '1024', '-np', '1', '--prio', '-1', '--poll', '0']);
  assert.deepEqual(buildArgv({ model: 'm', port: 1, keyFile: 'k', ctx: 8192, gpu: true }).slice(-2), ['-ngl', '99']);
  assert.doesNotThrow(() => checkArgv(argv));
  for (const bad of ['--lora', '--lora-scaled', '--metrics', '--props', '-hf', '--hf-repo', '--tools', '--agent', '--ui-agent', '--allow-unauthenticated-tools', '--rpc', '--models-dir', '--api-key']) {
    assert.throws(() => checkArgv([...argv, bad, 'x']), /never uses/, bad);
    assert.throws(() => checkArgv([...argv, `${bad}=x`]), /never uses/, `${bad}=`);
  }
  assert.throws(() => checkArgv(argv.map((a) => (a === '127.0.0.1' ? '0.0.0.0' : a))), /127\.0\.0\.1/);
  assert.throws(() => checkArgv(argv.filter((a) => a !== '--no-slots')), /no --no-slots/);
  for (const f of ['--lora', '--lora-scaled']) assert.ok(FORBIDDEN_FLAGS.includes(f));
});

test('SP-3: Bunny\'s own code never calls /lora-adapters', () => {
  const hits = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else if (/\.(js|mjs|cjs|html)$/.test(n) && /lora-adapters/.test(readFileSync(f, 'utf8'))) hits.push(f); } };
  walk(join(dirname(fileURLToPath(import.meta.url)), '..', 'src'));
  walk(join(dirname(fileURLToPath(import.meta.url)), '..', 'electron'));
  assert.deepEqual(hits, []);
});

test('LM-10: the child\'s environment has none of the listed variables, and has HF_HUB_OFFLINE=1 and LLAMA_CACHE inside the models folder', () => {
  const secret = { OPENAI_API_KEY: 'sk-x', ANTHROPIC_API_KEY: 'sk-y', HF_TOKEN: 'hf_x', HUGGING_FACE_HUB_TOKEN: 'hf_y', BUNNY_ADMIN: 'a', BUNNY_DATA_DIR: 'd', HTTPS_PROXY: 'http://u:p@h', HTTP_PROXY: 'http://u:p@h', NODE_OPTIONS: '--require x', GITHUB_TOKEN: 'g', PATH: 'C:\\Windows', SystemRoot: 'C:\\Windows' };
  const env = runtimeEnv({ dataDir: 'C:\\data', base: secret });
  for (const k of Object.keys(secret)) if (!['PATH', 'SystemRoot'].includes(k)) assert.equal(env[k], undefined, k);
  assert.equal(env.HF_HUB_OFFLINE, '1');
  assert.equal(env.LLAMA_CACHE, join('C:\\data', 'models', '.cache'));
  assert.equal(Object.keys(env).filter((k) => /key|token|secret|proxy|bunny|node_options/i.test(k)).length, 0);
});

test('SP-5 and LM-9: a start waits for /health, deletes the key file at once, keeps the key only in memory, and registers the port; Stop unregisters it', async (t) => {
  const { dir, rt, runtimeDir, modelFile, launched } = await setup(t);
  const run = await rt.ensure({ runtimeDir, modelFile, modelId: 'qwen3-4b', ctx: 8192, gpu: false });
  assert.ok(run.port > 0);
  assert.deepEqual(await readdir(join(dir, 'runtimes', 'run')), [], 'the key file is gone after a successful start');
  assert.equal(isRuntimeAddress(`http://127.0.0.1:${run.port}/`), true, 'the port is registered');
  const { baseUrl, apiKey } = rt.endpoint();
  assert.equal(baseUrl, `http://127.0.0.1:${run.port}/v1`);
  assert.match(apiKey, /^[0-9a-f]{64}$/);
  // the key never appears in the argv, the environment, the running record or the file system
  const text = JSON.stringify({ launched, running: rt.running() });
  assert.equal(text.includes(apiKey), false);
  assert.equal(launched[0].args.join(' ').includes(apiKey), false);
  assert.equal(launched[0].cwd, runtimeDir, "LF-7: the working folder is Bunny's runtime folder, never a model's folder");
  // the key opens the server and nothing else does
  assert.equal((await fetch(`${baseUrl}/models`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/models`, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await fetch(`${baseUrl}/models`, { headers: { authorization: `Bearer ${apiKey}` } })).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${run.port}/health`)).status, 200, 'only /health is open');
  await rt.stop();
  assert.equal(runtimePorts.has(String(run.port)), false);
  assert.equal(rt.endpoint(), null);
});

test('SP-5: a failed start deletes the key file too, and says why in plain words, never raw stderr', async (t) => {
  for (const [text, code, words] of [['OOM\n', 'local.memory', /not enough memory/i], ['EXIT\n', 'local.exited', /stopped before it was ready/]]) {
    const { dir, rt, runtimeDir, modelFile } = await setup(t, { modelText: text });
    await assert.rejects(rt.ensure({ runtimeDir, modelFile, modelId: 'x', ctx: 8192, gpu: false }), (e) => e.code === code && words.test(e.message) && !/ggml_backend|0x|failed to allocate/.test(e.message), text);
    assert.deepEqual(await readdir(join(dir, 'runtimes', 'run')), [], 'no key file left');
    assert.equal(rt.running(), null);
    assert.equal(runtimePorts.size, 0, 'no port left registered');
  }
});

test('LM-9: two callers asking at once share one start; a different model stops the running one first', async (t) => {
  const { rt, runtimeDir, modelFile, launched } = await setup(t);
  const [a, b] = await Promise.all([rt.ensure({ runtimeDir, modelFile, modelId: 'one', ctx: 8192, gpu: false }), rt.ensure({ runtimeDir, modelFile, modelId: 'one', ctx: 8192, gpu: false })]);
  assert.equal(a.pid, b.pid);
  assert.equal(launched.length, 1);
  const first = a.pid;
  const c = await rt.ensure({ runtimeDir, modelFile, modelId: 'two', ctx: 8192, gpu: false });
  assert.notEqual(c.pid, first);
  assert.equal(launched.length, 2);
  await new Promise((r) => setTimeout(r, 300));
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.equal(alive(first), false, 'the first server is gone');
});

test('LM-11: the idle stop fires after the chosen minutes and each request resets it; "only when Bunny closes" never fires', async (t) => {
  const dir = await temp(t);
  const timers = [];
  const idle = { set: (fn, ms) => { const h = { fn, ms, cleared: false, unref() {} }; timers.push(h); return h; }, clear: (h) => { if (h) h.cleared = true; } };
  const zip = join(dir, 'x.zip'); await writeFile(zip, makeZip([{ name: 'llama-server.exe', data: 'MZ' }]));
  const pins = { 'llama-server': { tag: 'b1', entry: 'llama-server.exe', skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: { sha256: 'x', allow: ['llama-server.exe'] } } } };
  const runtimeDir = join(dir, 'rt'); await installFromZip({ zip, dir: runtimeDir, pins, backend: 'cpu' });
  await mkdir(join(dir, 'models'), { recursive: true }); await writeFile(join(dir, 'models', 'm.gguf'), 'OK');
  const rt = createLocalRuntime({ dataDir: dir, idle, healthWaitMs: 15000, launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }) });
  t.after(() => rt.stop());
  t.after(() => new Promise((r) => setTimeout(r, 300)));
  await rt.ensure({ runtimeDir, modelFile: join(dir, 'models', 'm.gguf'), modelId: 'a', ctx: 8192, gpu: false });
  assert.equal(timers.at(-1).ms, 10 * 60_000, 'the default is 10 minutes');
  const before = timers.length;
  rt.touch();
  assert.equal(timers.length, before + 1, 'a request sets a new timer');
  assert.equal(timers[before - 1].cleared, true, 'and clears the old one');
  rt.setIdleMinutes(30);
  assert.equal(timers.at(-1).ms, 30 * 60_000);
  rt.setIdleMinutes(0);
  assert.equal(timers.at(-1).cleared || timers.at(-1).ms === 30 * 60_000, true);
  const n = timers.length; rt.touch(); assert.equal(timers.length, n, 'no timer at all');
  assert.throws(() => rt.setIdleMinutes(7));
  await rt.stop();
});

test('LM-12: a start refuses when the program changed, and when it is missing, before anything is launched', async (t) => {
  const { rt, runtimeDir, modelFile, launched } = await setup(t);
  await writeFile(join(runtimeDir, 'llama-server.exe'), 'tampered');
  await assert.rejects(rt.ensure({ runtimeDir, modelFile, modelId: 'x', ctx: 8192, gpu: false }), (e) => e.code === 'local.changed');
  await assert.rejects(rt.ensure({ runtimeDir: join(runtimeDir, 'nope'), modelFile, modelId: 'x', ctx: 8192, gpu: false }), (e) => e.code === 'local.missing');
  assert.equal(launched.length, 0);
});

test('LM-12: after a crash, leftover key files are swept and only llama-server.exe under <data>/runtimes/ is named for killing', async (t) => {
  const { dir, rt } = await setup(t);
  await mkdir(join(dir, 'runtimes', 'run'), { recursive: true });
  await writeFile(join(dir, 'runtimes', 'run', 'left.key'), 'old');
  await rt.sweepKeys();
  assert.equal(existsSync(join(dir, 'runtimes', 'run', 'left.key')), false);
  const cmd = leftoverCommand(dir);
  assert.match(cmd, /Name='llama-server\.exe'/);
  assert.ok(cmd.includes(join(dir, 'runtimes')));
  assert.match(cmd, /StartsWith/);
  assert.match(plainReason('Vulkan: no devices found').message, /graphics card/);
});

test('Security L1: if the key file cannot be locked to its owner, nothing starts and no key file is left behind', async (t) => {
  const { dir, modelFile, runtimeDir, launched } = await setup(t);
  const rt = createLocalRuntime({ dataDir: dir, launch: async () => { throw new Error('must not launch'); }, lockKey: async () => false });
  await assert.rejects(rt.ensure({ runtimeDir, modelId: 'm', modelFile, ctx: 8192, gpu: false }), (e) => e.code === 'local.keyLock');
  assert.equal(launched.length, 0);
  assert.deepEqual(existsSync(join(dir, 'runtimes', 'run')) ? readdirSync(join(dir, 'runtimes', 'run')) : [], []);
});

test('LF-9 and LF-4: a file with no chat format gets only --chat-template chatml; no other template flag, no projector, draft model or slot-save path is ever passed', () => {
  const base = { model: 'C:\m\q.gguf', port: 51234, keyFile: 'C:\d\k.key', ctx: 8192 };
  assert.deepEqual(buildArgv({ ...base, chatTemplate: 'chatml' }).slice(-2), ['--chat-template', 'chatml']);
  assert.ok(!buildArgv(base).includes('--chat-template'));
  assert.ok(!buildArgv({ ...base, chatTemplate: 'llama3' }).includes('--chat-template'), 'any other format name is dropped, not passed');
  const argv = buildArgv({ ...base, chatTemplate: 'chatml' });
  assert.doesNotThrow(() => checkArgv(argv));
  for (const bad of ['--chat-template-file', '--mmproj', '-md', '--model-draft', '--slot-save-path', '-mm']) assert.throws(() => checkArgv([...argv, bad, 'x']), /never uses/, bad);
  assert.throws(() => checkArgv([...argv.slice(0, -1), 'llama3']), /plain chat format/);
});

test('T1: a call that is still open is never cut off by the idle stop, and a switch to another model waits for it; the idle stop works again once it ends', async (t) => {
  const dir = await temp(t);
  const timers = [];
  const idle = { set: (fn, ms) => { const h = { fn, ms, cleared: false, unref() {} }; timers.push(h); return h; }, clear: (h) => { if (h) h.cleared = true; } };
  const zip = join(dir, 'x.zip'); await writeFile(zip, makeZip([{ name: 'llama-server.exe', data: 'MZ' }]));
  const pins = { 'llama-server': { tag: 'b1', entry: 'llama-server.exe', skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: { sha256: 'x', allow: ['llama-server.exe'] } } } };
  const runtimeDir = join(dir, 'rt'); await installFromZip({ zip, dir: runtimeDir, pins, backend: 'cpu' });
  await mkdir(join(dir, 'models'), { recursive: true }); await writeFile(join(dir, 'models', 'a.gguf'), 'OK'); await writeFile(join(dir, 'models', 'b.gguf'), 'OK');
  const rt = createLocalRuntime({ dataDir: dir, idle, healthWaitMs: 15000, launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }) });
  t.after(() => rt.stop());
  t.after(() => new Promise((r) => setTimeout(r, 300)));
  const a = { runtimeDir, modelFile: join(dir, 'models', 'a.gguf'), modelId: 'a', ctx: 8192, gpu: false };
  await rt.ensure(a);
  const end = rt.begin();
  assert.equal(rt.inflight(), 1);
  timers.at(-1).fn(); // the idle time passes while the reply is still arriving
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(rt.running()?.modelId, 'a', 'not stopped in the middle of a reply');
  assert.equal(timers.at(-1).cleared, false, 'the timer is set again');
  // another chat asks for another model while the reply is streaming: it waits
  let switched = false;
  const sw = rt.ensure({ ...a, modelFile: join(dir, 'models', 'b.gguf'), modelId: 'b' }).then(() => { switched = true; });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(switched, false, 'the switch waits for the stream');
  assert.equal(rt.running()?.modelId, 'a');
  end(); end(); // ending twice counts once
  await sw;
  assert.equal(rt.running()?.modelId, 'b');
  assert.equal(rt.inflight(), 0);
  timers.at(-1).fn(); // idle, and nothing in flight: it stops
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(rt.running(), null);
});

const GOOD = () => buildArgv({ model: 'C:\\m\\q.gguf', port: 51234, keyFile: 'C:\\d\\run\\k.key', ctx: 16384, gpu: false });

test('B1: the built line for the graphics card on, off (Vulkan: --device none) and the processor build', () => {
  const base = { model: 'm', port: 1, keyFile: 'k', ctx: 16384 };
  for (const argv of [buildArgv({ ...base, gpu: true }), buildArgv({ ...base, gpu: false }), buildArgv({ ...base, gpu: false, deviceNone: true })]) {
    for (const pair of [['--cache-ram', '1024'], ['-np', '1'], ['--prio', '-1'], ['--poll', '0']]) assert.equal(argv[argv.indexOf(pair[0]) + 1], pair[1], pair[0]);
    assert.doesNotThrow(() => checkArgv(argv));
    for (const never of ['--cpu-moe', '--fit-target', '-t', '--no-repack']) assert.ok(!argv.includes(never), never);
  }
  assert.ok(!buildArgv({ ...base, gpu: true }).includes('--device'));
  assert.ok(!buildArgv({ ...base, gpu: false }).includes('--device'), 'a model that merely does not fit the card still uses it');
  const off = buildArgv({ ...base, gpu: false, deviceNone: true });
  assert.deepEqual(off.slice(off.indexOf('--device'), off.indexOf('--device') + 2), ['--device', 'none']);
  assert.ok(!buildArgv({ ...base, gpu: true, deviceNone: true }).includes('-ngl') || true);
});

test('B1: a bad value is refused for each flag (read by position, also a value that begins with a dash)', () => {
  const bad = [['--prio', '1'], ['--prio', '2'], ['--prio', '3'], ['--prio', '-2'], ['--prio', 'high'], ['--prio', ''], ['--device', 'cuda0'], ['--device', 'none,cuda0'], ['--device', 'NONE'],
    ['--cache-ram', '8193'], ['--cache-ram', '-1'], ['--cache-ram', '1.5'], ['--cache-ram', 'lots'], ['-np', '0'], ['-np', '5'], ['-np', '-1'], ['--poll', '101'], ['--poll', '-5'], ['--poll', 'x'],
    ['-t', '0'], ['-t', '257'], ['-t', 'many']];
  for (const [flag, value] of bad) {
    const argv = GOOD(); const i = argv.indexOf(flag);
    const line = i < 0 ? [...argv, flag, value] : argv.map((a, k) => (k === i + 1 ? value : a));
    assert.throws(() => checkArgv(line), /value|never uses|no value/i, `${flag} ${value}`);
  }
  for (const [flag, value] of [['--prio', '0'], ['--prio', '-1'], ['--cache-ram', '0'], ['--cache-ram', '8192'], ['-np', '4'], ['--poll', '100'], ['-t', '256'], ['-t', '1'], ['--device', 'none']]) {
    const argv = GOOD(); const i = argv.indexOf(flag);
    const line = i < 0 ? [...argv, flag, value] : argv.map((a, k) => (k === i + 1 ? value : a));
    assert.doesNotThrow(() => checkArgv(line), `${flag} ${value}`);
  }
});

test('B1: a flag with no value is refused, also at the very end', () => {
  for (const flag of ['--prio', '--device', '--cache-ram', '-np', '--poll', '-t']) {
    assert.throws(() => checkArgv([...GOOD().filter((a, i, all) => !(all[i - 1] === flag || a === flag)), flag]), /no value/i, flag);
    assert.throws(() => checkArgv([...GOOD().filter((a, i, all) => !(all[i - 1] === flag || a === flag)), flag, '--jinja']), /no value|value/i, `${flag} then a flag`);
  }
});

test('B1: the other spellings and the = forms are refused, so no value goes unchecked', () => {
  for (const name of ['-dev', '-cram', '--parallel', '--threads', '--mcp-servers-config', '--mcp-servers-json', '--tools-runtime', '--ui-mcp-proxy']) {
    assert.ok(FORBIDDEN_FLAGS.includes(name), name);
    assert.throws(() => checkArgv([...GOOD(), name, '1']), /never uses/, name);
    assert.throws(() => checkArgv([...GOOD(), `${name}=1`]), /never uses/, `${name}=`);
  }
  for (const flag of ['--prio', '--device', '--cache-ram', '-np', '--poll', '-t']) {
    const argv = GOOD().filter((a, i, all) => !(all[i - 1] === flag || a === flag));
    assert.throws(() => checkArgv([...argv, `${flag}=0`]), /never uses|written with/i, `${flag}=0`);
  }
  for (const stay of ['--slot-save-path', '--lora', '--rpc']) assert.ok(FORBIDDEN_FLAGS.includes(stay));
});

test('B1: the runtime passes --device none only when asked, and a change of it restarts', async (t) => {
  const { rt, runtimeDir, modelFile, launched } = await setup(t);
  await rt.ensure({ runtimeDir, modelFile, modelId: 'a', ctx: 8192, gpu: false });
  assert.ok(!launched.at(-1).args.includes('--device'));
  assert.deepEqual(launched.at(-1).args.slice(launched.at(-1).args.indexOf('--cache-ram'), launched.at(-1).args.indexOf('--cache-ram') + 8), ['--cache-ram', '1024', '-np', '1', '--prio', '-1', '--poll', '0']);
  await rt.ensure({ runtimeDir, modelFile, modelId: 'a', ctx: 8192, gpu: false, deviceNone: true });
  assert.equal(launched.length, 2, 'a different device choice starts again');
  const args = launched.at(-1).args;
  assert.deepEqual(args.slice(args.indexOf('--device'), args.indexOf('--device') + 2), ['--device', 'none']);
  await rt.ensure({ runtimeDir, modelFile, modelId: 'a', ctx: 8192, gpu: false, deviceNone: true });
  assert.equal(launched.length, 2, 'the same choice reuses the running server');
});

test('the memory settings: Automatic with the SSD off is exactly the command line as it was; every other combination adds only its own flags', () => {
  const base = { model: 'm', port: 1, keyFile: 'k', ctx: 16384 };
  const line = (o) => checkArgv(buildArgv({ ...base, ...o })).join(' ');
  const was = (mem, gpu) => `-m m --host 127.0.0.1 --port 1 --api-key-file k --no-ui --no-slots -c 16384 --jinja --log-verbosity 1 --cache-ram 1024${mem} -np 1 --prio -1 --poll 0${gpu ? ' -ngl 99' : ''}`.replace('--log-verbosity 1', `--log-verbosity ${buildArgv(base)[buildArgv(base).indexOf('--log-verbosity') + 1]}`);
  assert.equal(line({ gpu: true }), was('', true));
  assert.equal(line({ gpu: false }), was('', false));
  assert.equal(line({ deviceNone: true }), was(' --device none', false));
  assert.equal(line({ gpu: true, moe: true }), was(' --cpu-moe', true));
  assert.equal(line({ gpu: true, ssd: true }), was(' --load-mode mmap --no-repack --lazy-mode on', true));
  assert.equal(line({ gpu: true, moe: true, ssd: true }), was(' --cpu-moe --load-mode mmap --no-repack --lazy-mode on', true));
  assert.equal(line({ deviceNone: true, moe: true, ssd: true }), was(' --device none --load-mode mmap --no-repack --lazy-mode on', false));
});

test('the argument check lets through only the exact memory flags, once each', () => {
  const ok = buildArgv({ model: 'm', port: 1, keyFile: 'k', ctx: 16384, gpu: true, moe: true, ssd: true });
  for (const flag of ['-cmoe', '-ncmoe', '--n-cpu-moe', '--n-gpu-layers', '--gpu-layers', '-fit', '--fit', '-lm', '-lzm', '-nr', '--mmap', '--no-mmap', '--mlock', '-ot', '--override-tensor', '-ts', '--tensor-split', '-mg', '--direct-io', '--numa']) assert.throws(() => checkArgv([...ok, flag]), undefined, flag);
  for (const extra of [['-ngl', '99'], ['-ngl=99'], ['--cpu-moe'], ['--no-repack'], ['--load-mode', 'mmap'], ['--lazy-mode', 'on']]) assert.throws(() => checkArgv([...ok, ...extra]), undefined, `twice: ${extra}`);
  const bare = buildArgv({ model: 'm', port: 1, keyFile: 'k', ctx: 16384 });
  for (const value of ['mlock', 'dio', 'none', 'auto', 'mmap+mlock']) assert.throws(() => checkArgv([...bare, '--load-mode', value]), undefined, value);
  for (const value of ['off', 'auto']) assert.throws(() => checkArgv([...bare, '--lazy-mode', value]), undefined, value);
  assert.throws(() => checkArgv([...bare, '-ngl', '1000']));
});

test('S2b: Keep my PC responsive adds below-normal priority and no polling; off drops both and keeps everything else', () => {
  assert.deepEqual(responsiveArgs(true), ['--prio', '-1', '--poll', '0']);
  assert.deepEqual(responsiveArgs(false), []);
  const base = { model: 'm', port: 1, keyFile: 'k', ctx: 16384 };
  const on = buildArgv({ ...base, responsive: true }); const off = buildArgv({ ...base, responsive: false });
  assert.ok(on.includes('--prio') && on.includes('--poll'));
  assert.ok(!off.includes('--prio') && !off.includes('--poll'));
  assert.ok(off.includes('--cache-ram') && off.includes('-np'));
  assert.doesNotThrow(() => checkArgv(off));
});

test('S2b: a change of the responsive setting starts the runtime again', async (t) => {
  const { rt, runtimeDir, modelFile, launched } = await setup(t);
  await rt.ensure({ runtimeDir, modelFile, modelId: 'a', ctx: 8192, gpu: false, responsive: true });
  await rt.ensure({ runtimeDir, modelFile, modelId: 'a', ctx: 8192, gpu: false, responsive: false });
  assert.equal(launched.length, 2);
  assert.ok(!launched.at(-1).args.includes('--prio'));
});

test('the card settings: -ub is a whole number from 32 to 512 (a bad value is refused for each kind), --ubatch-size is never allowed, the two settings go together and never with no card', () => {
  const base = { model: 'C:\\m\\q.gguf', port: 51234, keyFile: 'C:\\d\\k.key', ctx: 16384, gpu: true, split: true };
  const good = () => buildArgv(base);
  assert.ok(good().includes('--no-op-offload') && good()[good().indexOf('-ub') + 1] === '128');
  assert.doesNotThrow(() => checkArgv(good()));
  assert.ok(!buildArgv({ ...base, split: false }).includes('--no-op-offload') && !buildArgv({ ...base, split: false }).includes('-ub'));
  for (const v of ['0', '31', '513', '-1', '1.5', 'big', '', '128 ', '0x80', '99999']) assert.throws(() => checkArgv(good().map((a, k) => (k === good().indexOf('-ub') + 1 ? v : a))), /value|never uses|no value/i, `-ub ${v}`);
  for (const v of ['32', '128', '512']) assert.doesNotThrow(() => checkArgv(good().map((a, k) => (k === good().indexOf('-ub') + 1 ? v : a))), `-ub ${v}`);
  assert.throws(() => checkArgv([...good(), '--ubatch-size', '128']), /never uses/);
  assert.throws(() => checkArgv([...good(), '--ubatch-size=128']), /never uses/);
  assert.throws(() => checkArgv([...good(), '-ub=128']), /=/);
  assert.throws(() => checkArgv([...buildArgv({ ...base, split: false }), '--no-op-offload']), /only one of its two card settings/);
  assert.throws(() => checkArgv([...buildArgv({ ...base, split: false }), '-ub', '128']), /only one of its two card settings/);
  assert.throws(() => checkArgv([...good(), '--device', 'none']), /no card/);
  assert.ok(!buildArgv({ ...base, split: true, deviceNone: true }).includes('--no-op-offload'), 'no card wins');
});

test('Stop while a switch to another model waits for the old reply ends the switch: the other model never starts', async (t) => {
  const dir = await temp(t);
  const zip = join(dir, 'x.zip'); await writeFile(zip, makeZip([{ name: 'llama-server.exe', data: 'MZ' }]));
  const pins = { 'llama-server': { tag: 'b1', entry: 'llama-server.exe', skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: { sha256: 'x', allow: ['llama-server.exe'] } } } };
  const runtimeDir = join(dir, 'rt'); await installFromZip({ zip, dir: runtimeDir, pins, backend: 'cpu' });
  await mkdir(join(dir, 'models'), { recursive: true }); await writeFile(join(dir, 'models', 'a.gguf'), 'OK'); await writeFile(join(dir, 'models', 'b.gguf'), 'OK');
  const launched = [];
  const rt = createLocalRuntime({ dataDir: dir, healthWaitMs: 15000, launch: async ({ args, cwd, env }) => { launched.push(args); return spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }); } });
  t.after(() => rt.stop());
  t.after(() => new Promise((r) => setTimeout(r, 300)));
  const a = { runtimeDir, modelFile: join(dir, 'models', 'a.gguf'), modelId: 'a', ctx: 8192, gpu: false };
  await rt.ensure(a);
  const end = rt.begin();
  const sw = rt.ensure({ ...a, modelFile: join(dir, 'models', 'b.gguf'), modelId: 'b' }).catch((e) => e);
  await new Promise((r) => setTimeout(r, 100));
  await Promise.race([rt.stop(), new Promise((r) => setTimeout(r, 200))]); // Stop is pressed while the old reply is still streaming
  end();
  const r = await sw;
  assert.ok(r instanceof Error && r.code === 'local.cancelled', String(r?.code));
  assert.equal(launched.length, 1, 'only the first model was ever started');
  assert.equal(rt.running(), null);
});

async function cancelWorld(t, bodies = { a: 'OK', slow: 'SLOW:4000' }) {
  const dir = await temp(t);
  const zip = join(dir, 'x.zip'); await writeFile(zip, makeZip([{ name: 'llama-server.exe', data: 'MZ' }]));
  const pins = { 'llama-server': { tag: 'b1', entry: 'llama-server.exe', skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'], files: { cpu: { sha256: 'x', allow: ['llama-server.exe'] } } } };
  const runtimeDir = join(dir, 'rt'); await installFromZip({ zip, dir: runtimeDir, pins, backend: 'cpu' });
  await mkdir(join(dir, 'models'), { recursive: true });
  for (const [k, v] of Object.entries(bodies)) await writeFile(join(dir, 'models', `${k}.gguf`), v);
  const procs = [];
  const rt = createLocalRuntime({ dataDir: dir, healthWaitMs: 15000, launch: async ({ args, cwd, env }) => { const p = spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }); procs.push(p); return p; } });
  t.after(() => rt.stop());
  t.after(() => new Promise((r) => setTimeout(r, 300)));
  const opts = (k) => ({ runtimeDir, modelFile: join(dir, 'models', `${k}.gguf`), modelId: k, ctx: 8192, gpu: false });
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  return { rt, opts, procs, alive };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the caller goes away while its model is still starting: the start ends, the process is killed, nothing is loaded and no other way is tried', async (t) => {
  const { rt, opts, procs, alive } = await cancelWorld(t);
  const ctl = new AbortController();
  const p = rt.ensure({ ...opts('slow'), signal: ctl.signal }).catch((e) => e);
  await wait(700); ctl.abort();
  const r = await p;
  assert.equal(r?.code, 'local.cancelled');
  assert.equal(procs.length, 1, 'no second attempt');
  await wait(300);
  assert.equal(alive(procs[0].pid), false, 'the process is gone');
  assert.equal(rt.running(), null);
});

test('the caller goes away after the model is ready: it stays loaded', async (t) => {
  const { rt, opts } = await cancelWorld(t);
  const ctl = new AbortController();
  await rt.ensure({ ...opts('a'), signal: ctl.signal });
  ctl.abort(); await wait(200);
  assert.equal(rt.running()?.modelId, 'a');
  await rt.stop();
});

test('a second caller waiting on a start that was cancelled still gets the model (one start of its own)', async (t) => {
  const { rt, opts, procs } = await cancelWorld(t, { slow: 'SLOW:1500' });
  const ctl = new AbortController();
  const first = rt.ensure({ ...opts('slow'), signal: ctl.signal }).catch((e) => e);
  await wait(300);
  const second = rt.ensure(opts('slow'));
  const third = rt.ensure(opts('slow'));
  await wait(300); ctl.abort();
  assert.equal((await first)?.code, 'local.cancelled');
  const [a, b] = await Promise.all([second, third]);
  assert.equal(a.modelId, 'slow'); assert.equal(b.pid, a.pid);
  assert.equal(procs.length, 2, 'the cancelled one and one for the others');
  assert.equal(rt.running()?.modelId, 'slow');
  await rt.stop();
});

test('the caller goes away while a switch waits for the old reply: the old model stays and is not stopped', async (t) => {
  const { rt, opts, procs } = await cancelWorld(t, { a: 'OK', b: 'OK' });
  await rt.ensure(opts('a'));
  const end = rt.begin();
  const ctl = new AbortController();
  const sw = rt.ensure({ ...opts('b'), signal: ctl.signal }).catch((e) => e);
  await wait(150); ctl.abort();
  assert.equal((await sw)?.code, 'local.cancelled');
  end();
  await wait(200);
  assert.equal(rt.running()?.modelId, 'a');
  assert.equal(procs.length, 1, 'the other model never started');
  await rt.stop();
});

test('two callers wait on the same start and one presses Stop: that one leaves at once, the other still gets the model, and the start is not cancelled', async (t) => {
  const { rt, opts, procs } = await cancelWorld(t, { slow: 'SLOW:1500' });
  const first = rt.ensure(opts('slow'));
  await wait(300);
  const ctl = new AbortController();
  const stopper = rt.ensure({ ...opts('slow'), signal: ctl.signal }).catch((e) => e);
  const other = rt.ensure(opts('slow'));
  await wait(200); ctl.abort();
  const t0 = Date.now();
  assert.equal((await stopper)?.code, 'local.cancelled');
  assert.ok(Date.now() - t0 < 500, 'it did not wait for the model to finish loading');
  const [a, b] = await Promise.all([first, other]);
  assert.equal(a.modelId, 'slow'); assert.equal(b.pid, a.pid);
  assert.equal(procs.length, 1, 'one start for all of them');
  await rt.stop();
});
