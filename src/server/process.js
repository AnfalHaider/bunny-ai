/**
 * Starting and ending programs, shared by Bunny local (localRuntime, localModelsReal) and the engines.
 * `killTree` ends a process and everything it started; `minimalEnv` is the small environment a started program gets.
 */
import { execFile } from 'node:child_process';
import { taskkillPath } from './safeExec.js';

/** Kill a process and everything it started. Resolves when taskkill is done (or at once where there is none). */
export function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) { resolve(); return; }
    const tk = taskkillPath();
    if (tk) execFile(tk, ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    else { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } resolve(); }
  });
}

/** The small environment an engine starts with: only what a program needs to run on Windows. The caller adds the engine's own variables; no key and no token of Bunny's is here. */
export function minimalEnv(from = process.env) {
  const keep = ['SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'PATHEXT', 'PATH', 'Path', 'TEMP', 'TMP', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'];
  const out = {};
  for (const k of keep) if (from[k] !== undefined) out[k] = from[k];
  return out;
}
