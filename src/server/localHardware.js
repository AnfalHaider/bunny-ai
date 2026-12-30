/**
 * LOCAL-MODELS: what this PC has, and whether the downloaded program runs on it.
 *  - the graphics card's maker and name from Windows (Win32_VideoController), read before the program exists, to choose the CPU or the Vulkan build;
 *  - the card's memory from the program's own `--list-devices` (Windows' number caps at 4 GB, so it is not used);
 *  - the trial: `--version` must end with 0, run the same way a model is run (the Low helper, a kill-on-close job, the two-variable environment).
 * Everything that touches the PC is passed in, so the tests use stand-ins.
 */
import { execFile } from 'node:child_process';
import { dirname } from 'node:path';
import { powershellPath } from './safeExec.js';
import { runtimeEnv } from './localRuntime.js';

const KNOWN = [['nvidia', 'NVIDIA'], ['intel', 'Intel'], ['amd', 'AMD'], ['advanced micro', 'AMD'], ['ati', 'AMD'], ['qualcomm', 'Qualcomm']];
const VIRTUAL = /microsoft basic|remote display|virtual|vmware|hyper-v|parsec|citrix|displaylink/i;

/**
 * Names of graphics chips that are part of the processor and share the computer's memory (so their "memory" is not room of their own): Intel UHD, HD and Iris Graphics, Arc(TM) Graphics
 * with no model number, AMD Radeon(TM) Graphics and Radeon 780M-style names. A name that is new to this list is taken for a card; the exact answer is the driver's own, not asked here.
 */
export const isIntegratedName = (name) => {
  const n = String(name ?? '');
  if (/\bIntel\b.*\b(UHD|HD|Iris)\b.*\bGraphics\b/i.test(n)) return true;
  if (/\bIntel\b.*\bArc\(TM\)\s+Graphics\b/i.test(n) || /^Arc\(TM\)\s+Graphics$/i.test(n.replace(/^Intel\(R\)\s*/i, ''))) return true;
  if (/\bRadeon\(TM\)\s+Graphics\b/i.test(n) || /\bRadeon(\(TM\))?\s+\d{3,4}M\s+Graphics\b/i.test(n)) return true;
  return false;
};

/** The graphics cards in a --list-devices answer: the integrated chips left out. */
export const separateCards = (devices) => [...(devices ?? [])].filter((d) => d.totalBytes > 0 && !isIntegratedName(d.name));
/** The smallest separate card (it runs out of room first), or null: with only an integrated chip there is no card memory to count. */
export const smallestCard = (devices) => separateCards(devices).sort((a, b) => a.totalBytes - b.totalBytes)[0] ?? null;

/** The JSON of Get-CimInstance Win32_VideoController (one object or a list) -> { vendor, name } of the best real card, or null. */
export function parseVideoControllers(raw) {
  let rows; try { rows = JSON.parse(String(raw ?? '')); } catch { return null; }
  if (!Array.isArray(rows)) rows = rows ? [rows] : [];
  const cards = rows.map((r) => {
    const text = `${r?.AdapterCompatibility ?? ''} ${r?.Name ?? ''}`.toLowerCase();
    const vendor = KNOWN.find(([k]) => text.includes(k))?.[1] ?? null;
    return { vendor, driver: String(r?.DriverVersion ?? '').trim(), name: String(r?.Name ?? '').trim(), virtual: VIRTUAL.test(String(r?.Name ?? '')) };
  }).filter((c) => c.name && !c.virtual);
  // a separate NVIDIA/AMD card is preferred to the processor's own graphics
  const rank = (c) => (isIntegratedName(c.name) ? 0 : c.vendor === 'NVIDIA' ? 4 : c.vendor === 'AMD' ? 3 : c.vendor === 'Intel' ? 2 : 1); // an integrated chip is never preferred to a separate card, whoever makes either
  const best = cards.sort((a, b) => rank(b) - rank(a))[0];
  return best ? { vendor: best.vendor, name: best.name, ...(best.driver ? { driver: best.driver } : {}) } : null;
}

/** The two short commands of a trial: neither listens, loads a model or reads a key, so they carry none of a start's other arguments. */
export const TRIAL_ARGS = Object.freeze(['--version', '--list-devices']);

const exec = (file, args, { timeout = 15_000, env } = {}) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, timeout, env, maxBuffer: 1 << 20 }, (err, stdout) => resolve({ ok: !err, stdout: String(stdout ?? '') }));
});

/** The memory Windows can still promise (free commit), in bytes, or null: Win32_OperatingSystem.FreeVirtualMemory is in KB. */
export async function readFreeCommit({ run = exec, powershell = powershellPath() } = {}) {
  if (!powershell) return null;
  const r = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'], { timeout: 8000 });
  const kb = r.ok ? Number(String(r.stdout).trim()) : NaN;
  return Number.isSafeInteger(kb) && kb >= 0 ? kb * 1024 : null;
}

/** { vendor, name, driver? } of this PC's graphics card, or null (not Windows, no real card, or the question failed). */
export async function detectGpu({ run = exec, powershell = powershellPath() } = {}) {
  if (!powershell) return null;
  const r = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterCompatibility,DriverVersion | ConvertTo-Json -Compress']);
  return r.ok ? parseVideoControllers(r.stdout) : null;
}

/** The text of `llama-server --list-devices`: "  Vulkan0: NVIDIA GeForce RTX 3060 (12288 MiB, 11000 MiB free)" -> [{ name, totalBytes, freeBytes }]. */
export function parseListDevices(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*[A-Za-z]+\d+:\s*(.+?)\s*\((\d+)\s*MiB(?:,\s*(\d+)\s*MiB free)?\)\s*$/.exec(line);
    if (m) out.push({ name: m[1], totalBytes: Number(m[2]) * 1024 * 1024, freeBytes: m[3] === undefined ? null : Number(m[3]) * 1024 * 1024 });
  }
  return out;
}

/**
 * The trial and the card's memory, through the same launcher as a model run. `launch({ file, args, cwd, env, capture })` returns { exited, output(), pid }.
 * Resolves { ok, devices } and never throws; a program that does not end in 20 s counts as not working.
 */
export function createTrial({ launch, dataDir = null, env = () => runtimeEnv({ dataDir: dataDir ?? '.' }), timeoutMs = 20_000, kill = null } = {}) {
  async function one(exe, args, cwd) {
    if (!(args.length === 1 && TRIAL_ARGS.includes(args[0]))) throw new Error(`The trial may only run ${TRIAL_ARGS.join(' or ')}.`); // the only two command lines besides a real start (Security L4)
    let child;
    try { child = await launch({ file: exe, args, cwd, env: env(), capture: true }); } catch { return { ok: false, text: '' }; }
    let timer;
    const code = await Promise.race([child.exited, new Promise((r) => { timer = setTimeout(() => r('timeout'), timeoutMs); })]);
    clearTimeout(timer);
    if (code === 'timeout') { try { await kill?.(child.pid); } catch { /* it is gone or cannot be reached */ } return { ok: false, text: child.output?.() ?? '' }; }
    return { ok: code === 0, text: child.output?.() ?? '' };
  }
  const trial = async (exe, backend = 'cpu') => {
    const cwd = dirname(exe);
    const v = await one(exe, ['--version'], cwd);
    if (!v.ok) return { ok: false, devices: [] };
    const devices = backend === 'vulkan' ? parseListDevices((await one(exe, ['--list-devices'], cwd)).text) : [];
    return { ok: true, devices };
  };
  trial.devices = async (exe) => parseListDevices((await one(exe, ['--list-devices'], dirname(exe))).text);
  return trial;
}
