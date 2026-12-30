/**
 * A small diagnosis file for local models: <data>/logs/local-model.log, the last 200 lines, one line for every start, start failure, unexpected exit and failed call.
 * Facts only: time, model id, size, context, card on or off, fit result, free memory and card memory, time to start, error code, HTTP status. Every field is checked: a value that is not a short
 * plain token or a number is not written, and no other field exists, so a prompt, a reply, the server's own output, a key or a folder path cannot get in.
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const LOCAL_LOG_LINES = 200;
const GB = 1024 ** 3;

const token = (v, n = 60) => (typeof v === 'string' && v.length <= n && /^[\w.:-]+$/.test(v) ? v : null);
const whole = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) < 1e15 ? String(Math.round(Number(v))) : null);
const gb = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? `${(Number(v) / GB).toFixed(1)}GB` : null);
const FIELDS = [
  ['model', (v) => token(v)], ['size', whole], ['ctx', whole], ['gpu', (v) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : null)],
  ['refusal', (v) => token(v, 20)], ['tools', whole], ['tokens', whole], ['fit', (v) => token(v, 20)], ['freeRam', gb, 'ram'], ['freeVram', gb, 'vram'], ['freeCommit', gb, 'commit'], ['commitNeed', gb, 'commitneed'], ['ms', whole], ['code', (v) => token(v, 40)], ['retry', (v) => token(v, 20)], ['mode', (v) => token(v, 20)], ['share', (v) => token(v, 10)], ['ssd', (v) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : null)],
  ['status', (v) => (Number.isInteger(Number(v)) && Number(v) >= 100 && Number(v) <= 599 ? String(Number(v)) : null)],
];

export function createLocalLog({ dataDir, clock = Date.now }) {
  let chain = Promise.resolve();
  const lineFor = (ev) => {
    const kind = token(ev?.kind, 20) ?? 'event';
    const parts = [new Date(clock()).toISOString(), kind];
    for (const [key, clean, name] of FIELDS) { const v = ev?.[key] === undefined || ev?.[key] === null ? null : clean(ev[key]); if (v !== null) parts.push(`${name ?? key}=${v}`); }
    return parts.join(' ');
  };
  /** Adds one line; never throws, and never waits for a caller that gave up. */
  const add = (ev) => {
    chain = chain.then(async () => {
      try {
        const dir = join(dataDir, 'logs'); const file = join(dir, 'local-model.log');
        await mkdir(dir, { recursive: true });
        const old = (await readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean);
        old.push(lineFor(ev));
        if (old.length > LOCAL_LOG_LINES) await writeFile(file, `${old.slice(-LOCAL_LOG_LINES).join('\n')}\n`);
        else await appendFile(file, `${old.at(-1)}\n`);
      } catch { /* a log that cannot be written is not a reason to fail a start or a call */ }
    });
    return chain;
  };
  return { add };
}
