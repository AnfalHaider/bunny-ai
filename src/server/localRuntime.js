/**
 * LOCAL-MODELS LM-9 to LM-12 and Security's SP-3, SP-5, SP-6: starting, watching and stopping the model runtime (llama-server).
 *
 *  - The exact argv (LM-10), built here and checked here: loopback only, a per-run key FILE, no UI, no slots, no download, no tools, no RPC, no metrics, no props, no --lora.
 *  - The key: 32 random bytes, new for every start, written to <data>/runtimes/run/<id>.key with an owner-only ACL, read by the server once at start, and DELETED the moment /health answers 200
 *    (or the start fails). It then lives only in this process's memory. It is never in the argv, a log, a message or a response.
 *  - The environment: minimalEnv plus exactly two variables, HF_HUB_OFFLINE=1 and LLAMA_CACHE inside the models folder. No provider key, no token, no BUNNY_*, no proxy credentials, no NODE_OPTIONS.
 *  - The process starts by absolute path, hidden, with the models folder as its working directory. Through the model runner helper it is Low integrity and inside a kill-on-close job (SP-6).
 *  - While it runs, its port is registered, so nothing a model, a page or a device names can reach it (LM-17).
 *  - Idle stop, Stop now, quit: the whole tree is killed.
 */
import { randomBytes } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

import { registerRuntimePort, unregisterRuntimePort } from './ownAddress.js';
import { minimalEnv, killTree } from './process.js';
import { verifyRuntime } from './localRuntimeInstall.js';
import { powershellPath } from './safeExec.js';

export const LOG_VERBOSITY = 1; // S-LM4: no prompt text in the log at 1, 3 or 4; 1 is the quietest
export const HEALTH_WAIT_MS = 120_000;
export const SPLIT_UBATCH = 128;
export const IDLE_CHOICES = [5, 10, 30, 60, 0];

/** Flags that must never be on the command line. Matched on the flag name (before any "="). */
export const FORBIDDEN_FLAGS = ['-hf', '--hf-repo', '-hff', '--hf-file', '-hft', '--hf-token', '--tools', '--agent', '--ui-agent', '--mcp', '--mcp-config', '--allow-unauthenticated-tools', '--rpc', '--metrics', '--props',
  '--lora', '--lora-scaled', '--lora-init-without-apply', '--models-dir', '--models-preset', '--api-key', '--webui', '--ui', '--path', '--media-path', '--ssl-key-file', '--ssl-cert-file',
  '--chat-template-file', '--mmproj', '--mmproj-url', '-mm', '-mmu', '-md', '--model-draft', '--slot-save-path',
  '-dev', '-cram', '--parallel', '--threads', '--ubatch-size', // other spellings of flags whose value is checked: refused, so no value goes unchecked
  '--mcp-servers-config', '--mcp-servers-json', '--tools-runtime', '--ui-mcp-proxy', // LF-9: for a file Bunny did not download, none of these is ever passed
  // memory flags: only the exact ones memoryArgs builds are allowed; every other spelling and every related flag is refused
  '-cmoe', '-ncmoe', '--n-cpu-moe', '--n-gpu-layers', '--gpu-layers', '-fit', '--fit', '-lm', '-lzm', '-nr', '--mmap', '--no-mmap', '--mlock', '-dio', '-ndio', '--direct-io', '--no-direct-io', '--numa',
  '-ot', '--override-tensor', '-ts', '--tensor-split', '-mg', '--main-gpu', '-sm', '--split-mode', '--repack', '--offload', '--no-offload', '--op-offload', '--kv-offload', '--no-kv-offload', '-nkvo', '-kvo'];
/** Flags that may stand on the command line at most once. */
const ONCE = ['-ngl', '--cpu-moe', '--load-mode', '--no-repack', '--lazy-mode'];

/** Flags whose value is checked, by position: the value that follows must pass. */
const WHOLE = (lo, hi) => (v) => /^\d{1,4}$/.test(v) && Number(v) >= lo && Number(v) <= hi;
export const VALUE_RULES = Object.freeze({
  '--prio': (v) => v === '-1' || v === '0', // 1 to 3 would raise the priority, up to real time
  '--device': (v) => v === 'none',
  '--cache-ram': WHOLE(0, 8192),
  '-np': WHOLE(1, 4),
  '--poll': WHOLE(0, 100),
  '-t': WHOLE(1, 256),
  '-ub': WHOLE(32, 512), // the physical batch: smaller means a smaller working buffer on the card (the card settings of a model that does not fit it)
  '-ngl': WHOLE(0, 999),
  '--load-mode': (v) => v === 'mmap',
  '--lazy-mode': (v) => v === 'on',
});

/** The exact argv for one start (LM-10). */
/** "Use the SSD too": the person's own setting, off unless they switch it on. */
export const SSD_AVAILABLE = true;

/**
 * Every memory flag of a start, in one place. `moe`: the experts of a mixture-of-experts model stay in memory. `ssd`: the file is read from the disk as it is needed and its weights
 * are not copied into memory (no repacking), so a model bigger than the free memory can start.
 */
export function memoryArgs({ deviceNone = false, split = false, moe = false, ssd = false } = {}) {
  // `split`: the card settings, for a model whose working memory does not fit the card at the ordinary size: no offloading of operations to the card and a small physical batch. Only Bunny's own code asks for them.
  return ['--cache-ram', '1024', ...(deviceNone ? ['--device', 'none'] : split ? ['--no-op-offload', '-ub', String(SPLIT_UBATCH)] : []), ...(moe && !deviceNone ? ['--cpu-moe'] : []), ...(ssd ? ['--load-mode', 'mmap', '--no-repack', '--lazy-mode', 'on'] : [])];
}
/** "Keep my PC responsive": below-normal priority and no polling. */
export const responsiveArgs = (on = true) => (on === false ? [] : ['--prio', '-1', '--poll', '0']);

export function buildArgv({ model, port, keyFile, ctx, gpu = false, deviceNone = false, split = false, moe = false, ssd = false, responsive = true, verbosity = LOG_VERBOSITY, chatTemplate = null }) {
  return ['-m', model, '--host', '127.0.0.1', '--port', String(port), '--api-key-file', keyFile, '--no-ui', '--no-slots', '-c', String(ctx), '--jinja', '--log-verbosity', String(verbosity), ...memoryArgs({ deviceNone, split, moe, ssd }), '-np', '1', ...responsiveArgs(responsive), ...(gpu ? ['-ngl', '99'] : []), ...(chatTemplate === 'chatml' ? ['--chat-template', 'chatml'] : [])]; // LF-4: only the runner's own plain format, and only for a file with no chat format
}

/** Throws unless the argv is exactly what LM-10 allows. */
export function checkArgv(argv) {
  // read by position: the value of a checked flag is looked at where it stands (a value such as -1 begins with a dash and is not a flag name)
  const flags = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (!/^-/.test(a)) continue;
    const name = a.split('=')[0];
    if (FORBIDDEN_FLAGS.includes(name)) throw new Error(`The model runtime was about to start with ${name}, which Bunny never uses.`);
    if (ONCE.includes(name) && (flags.includes(name) || a.includes('='))) throw new Error(`The model runtime was about to start with ${name} twice or written with "=", which Bunny never does.`);
    if (Object.hasOwn(VALUE_RULES, name)) {
      if (a.includes('=')) throw new Error(`The model runtime was about to start with ${name} written with "=", which Bunny never uses.`);
      const value = argv[i + 1];
      if (value === undefined || (/^-/.test(String(value)) && !/^-\d+$/.test(String(value)))) throw new Error(`The model runtime's ${name} has no value.`);
      if (!VALUE_RULES[name](String(value))) throw new Error(`The model runtime was about to start with ${name} ${String(value).slice(0, 20)}, a value Bunny never uses.`);
      i += 1;
    }
    flags.push(name);
  }
  for (const need of ['-m', '--host', '--port', '--api-key-file', '--no-ui', '--no-slots', '-c', '--jinja']) if (!flags.includes(need)) throw new Error(`The model runtime's command line has no ${need}.`);
  // the two card settings go together and only with the card in use
  if (flags.includes('--no-op-offload') !== flags.includes('-ub')) throw new Error('The model runtime was about to start with only one of its two card settings.');
  if (flags.includes('--no-op-offload') && flags.includes('--device')) throw new Error('The model runtime was about to start with the card settings and no card.');
  const ct = argv.indexOf('--chat-template');
  if (ct >= 0 && argv[ct + 1] !== 'chatml') throw new Error('The model runtime may only be given its own plain chat format.');
  if (argv[argv.indexOf('--host') + 1] !== '127.0.0.1') throw new Error('The model runtime may only listen on 127.0.0.1.');
  return argv;
}

/** The environment of the runtime: nothing of Bunny's, two variables of its own. */
export function runtimeEnv({ dataDir, base = process.env, cacheDir = null }) {
  return { ...minimalEnv(base), NoDefaultCurrentDirectoryInExePath: '1', HF_HUB_OFFLINE: '1', LLAMA_CACHE: cacheDir ?? join(dataDir, 'models', '.cache') }; // B2: the cache lives in the download folder, so nothing new appears on the data drive
}

// Windows' codes for a program that faulted: an access violation, a broken stack, an instruction the processor does not have.
const FAULT_CODES = [0xC0000005, 0xC0000409, 0xC000001D];
export const isFault = (code) => code !== null && code !== undefined && FAULT_CODES.includes(Number(code) >>> 0);
export const FAULT_WORDS = 'The model program stopped because of a fault. Try again. If it keeps happening, try another model.';

/** What the last lines of stderr mean, in plain words: never the raw text (LM-9). */
export function plainReason(stderr, code = null) {
  const t = String(stderr ?? '');
  // the memory wordings from Ollama, llm/status.go (commit 16d307ba). MIT, Copyright (c) Ollama.
  if (/not enough memory|insufficient memory|allocation failed|failed to reserve graph|vk_error_out_of_device_memory|out of memory|failed to allocate|cudaMalloc|bad_alloc|unable to allocate|ErrorOutOfDeviceMemory/i.test(t)) return { code: 'local.memory', message: 'There was not enough memory to load that model. Close other apps or choose a smaller model.' };
  if (/invalid argument|unknown argument|unrecognized argument|unknown option/i.test(t)) return { code: 'local.exited', message: "The model program didn't accept one of its settings, so it didn't start." };
  if (/failed to load model|error loading model|invalid magic|unexpected end of file|gguf/i.test(t)) return { code: 'local.loadFailed', message: 'The model file could not be loaded. Delete it and download it again.' };
  if (isFault(code)) return { code: 'local.exited', message: FAULT_WORDS };
  // words about the card failing: the program names the card in its ordinary lines too
  if (/no devices|(?:vulkan|gpu)[^\n]{0,80}(?:fail|error|not (?:found|supported)|unsupported)|(?:fail|error)[^\n]{0,80}(?:vulkan|gpu)/i.test(t)) return { code: 'local.gpu', message: "The graphics card couldn't be used. Turn off Use graphics card and try again." };
  return { code: 'local.exited', message: 'The model runtime stopped before it was ready.' };
}

/** A free loopback port, picked at random by the system. */
export const pickPort = () => new Promise((resolve, reject) => { const s = createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

/** Does anything answer on this PC's own LAN address at that port? (It must not: the server listens on 127.0.0.1 only.) */
export function lanReachable(port, { interfaces = networkInterfaces } = {}) {
  const addrs = Object.values(interfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  return Promise.all(addrs.map((host) => new Promise((resolve) => {
    const s = connect({ host, port, timeout: 1500 });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
    s.once('timeout', () => { s.destroy(); resolve(false); });
  }))).then((all) => all.some(Boolean));
}

const icacls = (file) => new Promise((resolve) => {
  if (process.platform !== 'win32') return resolve(true);
  const user = process.env.USERNAME;
  if (!user) return resolve(false); // no user name: the key file cannot be locked to its owner, so nothing starts (LF L1)
  execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), [file, '/inheritance:r', '/grant:r', `${user}:(R,W,D)`], { windowsHide: true }, (err) => resolve(!err));
});

/** The default launch: through the model runner helper (Low, in the job), by absolute path, hidden, no shell. */
export function helperLaunch(helper) {
  return async ({ file, args, cwd, env, capture = false }) => {
    const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const wrapped = await helper.wrap({ cwd, commandLine: [file, ...args].map(quote).join(' ') });
    if (!wrapped.ok) throw Object.assign(new Error(`The model runner helper is not available: ${wrapped.why}`), { code: 'local.helper' });
    return spawnTracked(wrapped.file, wrapped.args, { cwd, env, capture });
  };
}

/** Spawn and keep what Bunny needs to watch: the pid, the last stderr, and when it ends. */
export function spawnTracked(file, args, { cwd, env, capture = false }) {
  const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], shell: false });
  let stderr = '';
  let stdout = '';
  // read and dropped: nothing the server prints is kept (LM-9). Only a short trial (`--version`, `--list-devices`) asks to keep its words (capture), and they are never logged.
  child.stdout.on('data', (c) => { if (capture) stdout = (stdout + c).slice(-8000); });
  child.stderr.on('data', (c) => { stderr = (stderr + c).slice(-4000); });
  const exited = new Promise((resolve) => { child.on('close', (code) => resolve(code)); child.on('error', () => resolve(-1)); });
  return { pid: child.pid, exited, stderr: () => stderr, output: () => `${stdout}
${stderr}` };
}

export class RuntimeStartError extends Error {
  constructor(code, message) { super(message); this.name = 'RuntimeStartError'; this.code = code; }
}

/**
 * @param {object} o
 * @param {string} o.dataDir
 * @param {(args:{file:string,args:string[],cwd:string,env:object})=>Promise<{pid:number,exited:Promise<number>,stderr:()=>string}>} o.launch
 * @param {(url:string, key:string)=>Promise<number>} [o.health]  GET /health, resolves the status (0 when nothing answers)
 */
export function createLocalRuntime({ dataDir, launch, health = httpHealth, port = pickPort, lan = lanReachable, lockKey = icacls, kill = killTree, healthWaitMs = HEALTH_WAIT_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = Date.now, idle = { set: setTimeout, clear: clearTimeout }, onEvent = () => {} }) {
  const runDir = join(dataDir, 'runtimes', 'run');
  const modelsDir = join(dataDir, 'models');
  let current = null; // { pid, port, key, modelId, ctx, gpu, startedAt, lastUsed, exited }
  let starting = null;
  let idleMinutes = 10;
  let idleTimer = null;

  const keyPath = (id) => join(runDir, `${id}.key`);
  async function dropKey(path) { if (path) await rm(path, { force: true }).catch(() => {}); }
  /** The next start (and a crash) deletes any key file a dead run left (LM-12). */
  async function sweepKeys() { for (const n of await readdir(runDir).catch(() => [])) if (n.endsWith('.key')) await rm(join(runDir, n), { force: true }).catch(() => {}); }

  let inflight = 0; let drained = [];
  /** A call to the model begins (T1): the server is not stopped by the idle timer, or switched to another model, until every call that began has ended. Returns the function that ends it (once). */
  function begin() {
    inflight += 1; if (current) { current.lastUsed = clock(); } armIdle();
    let ended = false;
    return () => { if (ended) return; ended = true; inflight = Math.max(0, inflight - 1); if (current) current.lastUsed = clock(); if (inflight === 0) { const w = drained; drained = []; for (const r of w) r(); } armIdle(); };
  }
  const waitForCalls = (maxMs = 10 * 60_000, signal = null) => (inflight === 0 || signal?.aborted ? Promise.resolve() : new Promise((resolve) => { const t = setTimeout(resolve, maxMs); t.unref?.(); const done = () => { clearTimeout(t); signal?.removeEventListener('abort', done); resolve(); }; signal?.addEventListener('abort', done, { once: true }); drained.push(done); }));
  function armIdle() {
    idle.clear(idleTimer); idleTimer = null;
    if (!current || !idleMinutes) return;
    idleTimer = idle.set(() => { if (inflight > 0) { armIdle(); return; } stop().catch(() => {}); }, idleMinutes * 60_000); // a reply that is still arriving is never cut off by the idle stop
    idleTimer.unref?.();
  }

  async function startOne(gen, { signal = null, runtimeDir, modelFile, modelId, ctx, gpu, deviceNone = false, split = false, moe = false, ssd = false, responsive = true, cacheDir = null, chatTemplate = null }) {
    const ok = await verifyRuntime(runtimeDir);
    if (!ok.ok) throw new RuntimeStartError(ok.missing ? 'local.missing' : 'local.changed', ok.missing ? "Bunny local isn't set up on this PC." : "Bunny local's program changed on disk.");
    await mkdir(runDir, { recursive: true });
    await mkdir(modelsDir, { recursive: true });
    await sweepKeys();
    const id = randomBytes(8).toString('hex');
    const key = randomBytes(32).toString('hex'); // new for every start
    const file = keyPath(id);
    await writeFile(file, key, { mode: 0o600 });
    if ((await lockKey(file)) === false) { await dropKey(file); throw new RuntimeStartError('local.keyLock', "Bunny couldn't lock the key file to your account, so it didn't start the model."); }
    let lastErr = null;
    const cancelled = () => stopGen !== gen || signal?.aborted === true; // Stop, or the caller went away (its own start only: nothing that is already loaded is touched)
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (cancelled()) { await dropKey(file); throw new RuntimeStartError('local.cancelled', 'The start was stopped.'); }
      const p = await port();
      const argv = checkArgv(buildArgv({ model: modelFile, port: p, keyFile: file, ctx, gpu, deviceNone, split, moe, ssd, responsive, chatTemplate }));
      registerRuntimePort(p); // from here on nothing a model, a page or a device names may reach this port
      let proc;
      // LF-7: the working folder is Bunny's runtime folder, never a model's folder
      try { proc = await launch({ file: ok.exe, args: argv, cwd: runtimeDir, env: runtimeEnv({ dataDir, cacheDir }) }); } catch (err) { unregisterRuntimePort(p); await dropKey(file); throw err; }
      let exitedEarly = null;
      proc.exited.then((code) => { exitedEarly = code; });
      const until = clock() + healthWaitMs;
      let status = 0;
      while (clock() < until && exitedEarly === null && !cancelled()) {
        status = await health(`http://127.0.0.1:${p}/health`, key).catch(() => 0);
        if (status === 200) break;
        await sleep(150);
      }
      if (status === 200) {
        // Stop in the same instant the check said ready: one more look, so that start does not finish
        if (cancelled()) { await kill(proc.pid); unregisterRuntimePort(p); await dropKey(file); throw new RuntimeStartError('local.cancelled', 'The start was stopped.'); }
        await dropKey(file); // SP-5: the server read the key once, at start: the file has done its job
        if (await lan(p)) { await kill(proc.pid); unregisterRuntimePort(p); throw new RuntimeStartError('local.lan', 'The model runtime answered on the network, so Bunny stopped it.'); }
        current = { pid: proc.pid, port: p, key, modelId, ctx, gpu, deviceNone, split, moe, ssd, responsive, chatTemplate, startedAt: clock(), lastUsed: clock(), exited: proc.exited };
        proc.exited.then((code) => { if (current?.pid === proc.pid) { const gone = current; unregisterRuntimePort(p); current = null; idle.clear(idleTimer); try { onEvent({ kind: 'exited', model: gone.modelId, ctx: gone.ctx, gpu: gone.gpu, ...(isFault(code) ? { fault: true } : {}) }); } catch { /* a note only */ } } }); // it stopped by itself (a stop by Bunny clears `current` first)
        armIdle();
        return current;
      }
      // not ready: end it, read why, and (for a port that was taken) try again with another port
      await kill(proc.pid);
      unregisterRuntimePort(p);
      if (cancelled()) { await dropKey(file); throw new RuntimeStartError('local.cancelled', 'The start was stopped.'); }
      lastErr = { ...plainReason(proc.stderr(), exitedEarly), vulkan: /ErrorOutOfDeviceMemory|vk_error_out_of_device_memory|failed to allocate Vulkan\d+ buffer/i.test(String(proc.stderr() ?? '')) };
      if (exitedEarly === null) lastErr = { code: 'local.timeout', message: 'The model took too long to start.' };
      if (!/address already in use|bind|EADDRINUSE/i.test(proc.stderr())) break;
    }
    await dropKey(file);
    const startError = new RuntimeStartError(lastErr?.code ?? 'local.exited', lastErr?.message ?? 'The model runtime stopped before it was ready.');
    startError.vulkan = lastErr?.vulkan === true; // the graphics card's own memory ran out (not the PC's)
    throw startError;
  }

  /** Single flight: two callers asking at once share one start. A different model stops the running one first. */
  async function ensure(opts) {
    if (current && current.modelId === opts.modelId && current.ctx === opts.ctx && current.gpu === opts.gpu && Boolean(current.deviceNone) === Boolean(opts.deviceNone) && Boolean(current.split) === Boolean(opts.split) && Boolean(current.moe) === Boolean(opts.moe) && Boolean(current.ssd) === Boolean(opts.ssd) && (current.responsive !== false) === (opts.responsive !== false) && (current.chatTemplate ?? null) === (opts.chatTemplate ?? null)) { current.lastUsed = clock(); armIdle(); return current; }
    // callers who waited on a start that was cancelled run one start of their own, one after the other
    while (starting) {
      const s = starting;
      const sig = opts.signal;
      let off = () => {};
      const gone = sig ? new Promise((r) => { if (sig.aborted) r(); else { sig.addEventListener('abort', r, { once: true }); off = () => sig.removeEventListener('abort', r); } }) : null; // a waiter who presses Stop leaves at once; the start it waited on goes on for the others
      await (gone ? Promise.race([s.catch(() => {}), gone]) : s.catch(() => {}));
      off();
      if (sig?.aborted) throw new RuntimeStartError('local.cancelled', 'The start was stopped.');
      if (starting === s) starting = null;
      if (current?.modelId === opts.modelId) return current;
      if (opts.signal?.aborted) throw new RuntimeStartError('local.cancelled', 'The start was stopped.');
    }
    const gen = stopGen; // taken before the wait for a reply that is streaming: a Stop during that wait ends this start
    starting = (async () => { if (current) { await waitForCalls(undefined, opts.signal); if (opts.signal?.aborted || stopGen !== gen) throw new RuntimeStartError('local.cancelled', 'The start was stopped.'); await stopCurrent(); } return startOne(gen, opts); })(); // a switch waits for the reply that is streaming (LM-9)
    try { return await starting; } finally { starting = null; }
  }

  // Stop (the person's, or the idle stop) also ends a start that is under way, between and during its attempts; a switch to another model does not count as one
  let stopGen = 0;
  async function stop() { stopGen += 1; return stopCurrent(); }
  async function stopCurrent() {
    idle.clear(idleTimer); idleTimer = null;
    const c = current;
    if (!c) return false;
    current = null;
    unregisterRuntimePort(c.port);
    await kill(c.pid);
    await c.exited.catch(() => {});
    return true;
  }

  return {
    ensure, stop, stopGeneration: () => stopGen,
    touch: () => { if (current) { current.lastUsed = clock(); armIdle(); } },
    begin, inflight: () => inflight,
    setIdleMinutes: (m) => { if (!IDLE_CHOICES.includes(m)) throw new Error('Choose 5, 10, 30 or 60 minutes, or only when Bunny closes.'); idleMinutes = m; armIdle(); },
    /** Looked up per request (LM-2): never stored anywhere. */
    endpoint: () => (current ? { baseUrl: `http://127.0.0.1:${current.port}/v1`, apiKey: current.key } : null),
    running: () => (current ? { modelId: current.modelId, ctx: current.ctx, pid: current.pid, port: current.port, startedAt: current.startedAt, lastUsed: current.lastUsed } : null),
    sweepKeys,
    keyPath,
  };
}

/** GET /health over loopback; resolves the status code, 0 when nothing answers. */
export async function httpHealth(url) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(2000) }); return r.status; } catch { return 0; }
}

/** Kill any llama-server.exe whose image is under <data>/runtimes/ (a crash of Bunny left it), and only those; returns the PowerShell it ran (so a test can read it). */
export function leftoverCommand(dataDir) {
  const root = join(dataDir, 'runtimes').replace(/'/g, "''");
  return `Get-CimInstance Win32_Process -Filter "Name='llama-server.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith('${root}\\', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
}
export function killLeftovers(dataDir, { run = (cmd) => new Promise((r) => execFile(powershellPath() ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 20_000 }, () => r())) } = {}) {
  return process.platform === 'win32' ? run(leftoverCommand(dataDir)) : Promise.resolve();
}
