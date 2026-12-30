/**
 * Programs the model starts and leaves running: a dev server, a watcher, a
 * long build. run_command waits for a command to finish; these keep going, and
 * the model reads their output when it wants and stops them when it is done.
 *
 * Every process belongs to the chat that started it and runs inside that
 * chat's folder. They all stop when Bunny AI closes.
 */
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { POWERSHELL_PRELUDE, NON_INTERACTIVE, translateChains } from './workspace.js';
import { taskkillPath } from './safeExec.js';

const GUARD = fileURLToPath(new URL('./procGuard.js', import.meta.url));
const MAX_KEPT = 40_000;       // characters of output kept per process
const MAX_RUNNING = 6;         // per chat

/**
 * v0.1.20 piece E: a program that stopped to ask something. Its output ends, with no newline, in a prompt ("Enter pairing code: ", "Password:", "Continue? [y/N] ").
 * @returns {string} the prompt line, or '' when the output does not end in one
 */
export function promptAtEnd(out) {
  const text = String(out ?? '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
  if (!text || /\n\s*$/.test(text) && !/\[(?:y\/n|yes\/no)\]\s*$|\((?:y\/n|yes\/no)\)\s*$/i.test(text.trimEnd())) return '';
  const line = text.split('\n').pop().trimEnd();
  if (!line || line.length > 200) return '';
  return /(?:[:?>]\s*$|\bpass(?:word|phrase|code)\b|\bpairing code\b|\b(?:verification|auth|one[- ]time|otp)\s+code\b|\benter (?:the |a |your )?code\b|\[(?:y\/n|yes\/no)\]|\((?:y\/n|yes\/no)\)|press (?:enter|any key))/i.test(line) ? line : '';
}

/** What a process_input call shows the person (masked when it is a secret) and what is written to the log: never the text itself. */
export function inputCard({ id, text = '', secret = false } = {}) {
  const n = String(text ?? '').length;
  return { title: `Answer the prompt of ${String(id ?? '').slice(0, 10)}`, shown: secret ? `${'•'.repeat(Math.min(n, 12))} (hidden, ${n} characters)` : String(text ?? '').slice(0, 200) };
}
export const describeInputStep = (args = {}) => `Answered the prompt of ${String(args.id ?? '').slice(0, 10)} (${String(args.text ?? '').length} characters${args.secret ? ', hidden' : ''})`;
/** The call's arguments as they may be kept in a log or the transcript: the text is gone. */
export const redactInputArgs = (args = {}) => ({ id: args.id, secret: Boolean(args.secret), text: '[not kept]' });

export const PROCESS_INPUT_RISK = { process_input: 'run' }; // and it always shows a card, whatever the permission mode (the caller's rule: see ALWAYS_ASK)
export const ALWAYS_ASK = new Set(['process_input']);
export function processInputDefinition() {
  return {
    type: 'function',
    function: {
      name: 'process_input',
      description: 'Answer a prompt that a program started with start_process is waiting on ("waiting for input: ..."). Ask the person with ask_user first when it needs their answer; '
        + 'set secret: true for a code or password, and the person types it into the card themselves: you never see or send it. The text is not kept in the chat or the log. Only a program started with start_process interactive: true takes input.',
      parameters: { type: 'object', properties: { id: { type: 'string', description: 'The program\'s id, e.g. p1' }, text: { type: 'string', description: 'What to type (not for a secret)' }, secret: { type: 'boolean', description: 'true for a code or password: the person enters it' } }, required: ['id'] },
    },
  };
}

/** run_command that stopped at a prompt: what the model is told. */
export const WAITING_COMMAND_ERROR = 'ERROR: the command is waiting for input. Next step: start it with start_process (interactive: true), then answer with process_input.';

/**
 * A secret the person typed never reaches the model: the program may echo it (a pipe has no terminal to hide it). New output waits in `p.pending`; every copy of a secret is taken
 * out of it, and while the program runs the last (longest secret - 1) characters are held back, so an echo that arrives in pieces is never half-visible. Only then does text move to
 * `p.out`, which is append-only: `p.read` stays a valid index, and nothing a secret touched is ever cut.
 */
function flush(p, final = false) {
  for (const secret of p.secrets) if (secret && p.pending.includes(secret)) p.pending = p.pending.split(secret).join('[hidden]');
  const hold = !final && p.secrets.length ? Math.max(...p.secrets.map((x) => x.length)) - 1 : 0;
  const move = p.pending.length - hold;
  if (move <= 0) return;
  p.out += p.pending.slice(0, move);
  p.pending = p.pending.slice(move);
  if (p.out.length > MAX_KEPT * 2) {
    const cut = p.out.length - MAX_KEPT;
    p.out = p.out.slice(cut);
    p.read = Math.max(0, p.read - cut);
  }
}

export function createProcessStore() {
  const procs = new Map();
  let counter = 0;

  /** F13: `launch` ({ file, args, env } from confine.js) starts the program through the low-integrity helper instead of PowerShell. */
  function start({ command, cwd, owner, launch = null, interactive = false, onEnd = null, onClosing = null }) {
    const running = [...procs.values()].filter((p) => p.owner === owner && p.exitCode === null);
    if (running.length >= MAX_RUNNING) {
      throw new Error(`${MAX_RUNNING} programs are already running in this chat. Stop one first.`);
    }
    counter += 1;
    const id = `p${counter}`;
    // W4-1d: run it under procGuard, which stops the program's whole tree if this server ever disappears. It is detached so Windows does not end it together with the server (a job object would, before it could clean up).
    const win = process.platform === 'win32';
    const inner = launch ? [launch.file, ...launch.args] : win
      ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', `${POWERSHELL_PRELUDE}
${translateChains(command)}`]
      : ['sh', '-c', command];
    const child = spawn(process.execPath, [GUARD, String(process.pid), JSON.stringify(inner), ...(interactive ? ['stdin'] : [])],
      { cwd, windowsHide: true, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...(launch ? launch.env : { ...process.env, ...(win ? NON_INTERACTIVE : {}) }), ELECTRON_RUN_AS_NODE: '1' } });
    child.stdin?.on('error', () => {}); // held open on purpose: its end tells the guard this server is gone
    const p = { id, command, cwd, owner, child, onClosing, out: '', read: 0, exitCode: null, started: Date.now(), interactive, secrets: [], pending: '' };
    const add = (chunk) => { p.pending += chunk.toString(); flush(p, Boolean(p.closed)); };
    child.stdout?.on('data', add);
    child.stderr?.on('data', add);
    child.on('exit', (code) => { if (p.exitCode === null) p.exitCode = code ?? -1; if (!p.closing) onEnd?.(); });
    child.on('close', () => { p.closed = true; flush(p, true); }); // every stream has ended: the held-back tail is safe to show
    child.on('error', (err) => { p.closed = true; add(`\n${err.message}\n`); p.exitCode = -1; if (!p.closing) onEnd?.(); });
    procs.set(id, p);
    return p;
  }

  function get(id, owner) {
    const p = procs.get(String(id ?? '').trim());
    if (!p || (owner && p.owner !== owner)) throw new Error(`No program called ${id} in this chat. list_processes shows them.`);
    return p;
  }

  /** What the program printed since the last read. */
  function read(id, owner) {
    const p = get(id, owner);
    const fresh = p.out.slice(p.read);
    p.read = p.out.length;
    const waiting = p.exitCode === null ? promptAtEnd(p.out) : '';
    return { id: p.id, command: p.command, running: p.exitCode === null, exitCode: p.exitCode, output: fresh, ...(waiting ? { waiting } : {}) };
  }

  /** Wait until the program prints something that settles, finishes, or the time is up. */
  async function settle(id, owner, seconds = 5) {
    const p = get(id, owner);
    const until = Date.now() + Math.max(1, Math.min(30, Number(seconds) || 5)) * 1000;
    let lastLength = -1;
    let quietSince = Date.now();
    while (Date.now() < until && p.exitCode === null) {
      await new Promise((r) => setTimeout(r, 250));
      if (p.out.length !== lastLength) { lastLength = p.out.length; quietSince = Date.now(); }
      // A server that has printed its address and gone quiet is ready.
      if (p.out.length && Date.now() - quietSince > 1500 && promptAtEnd(p.out)) break; // it stopped at a prompt: do not wait out the time
      if (p.out.length && Date.now() - quietSince > 1500 && /https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)/i.test(p.out)) break;
    }
    return read(id, owner);
  }

  /** Type an answer into a running program's prompt. The text is written to the program and kept nowhere. */
  function write(id, owner, text, { secret = false } = {}) {
    const p = get(id, owner);
    if (!p.interactive) throw new Error(`${p.id} was not started to take input. Stop it and start it again with interactive: true.`);
    if (p.exitCode !== null) throw new Error(`${p.id} has finished; there is no prompt to answer.`);
    const value = String(text ?? '');
    if (value.length > 4000 || /[\r\n\0]/.test(value)) throw new Error('An answer is one line of at most 4000 characters.');
    if (!p.child.stdin?.writable) throw new Error(`${p.id} cannot take input.`);
    if (secret && value) p.secrets.push(value); // before the program can echo it
    p.child.stdin.write(`${JSON.stringify({ in: value })}\n`);
    p.read = p.out.length; // what comes next is new output
    return { id: p.id, sent: true, characters: value.length };
  }

  async function stop(id, owner) {
    const p = get(id, owner);
    if (p.exitCode === null) await killTree(p);
    return { id: p.id, stopped: true };
  }

  function list(owner) {
    return [...procs.values()].filter((p) => !owner || p.owner === owner).map((p) => ({
      id: p.id, command: p.command, running: p.exitCode === null, exitCode: p.exitCode, started: p.started,
    }));
  }

  async function stopAll() {
    // Said to each record before anything is ended or awaited: Bunny is closing, so this end is not the program's own.
    for (const p of procs.values()) if (p.exitCode === null && !p.closing) { p.closing = true; p.onClosing?.(); }
    await Promise.all([...procs.values()].filter((p) => p.exitCode === null).map((p) => killTree(p).catch(() => {})));
  }

  /** Everything kept from a program's output, for the person to look at; the model's place is not moved. */
  function log(id) {
    const p = procs.get(String(id ?? ''));
    if (!p) throw new Error('No such program.');
    return { id: p.id, command: p.command, running: p.exitCode === null, exitCode: p.exitCode, owner: p.owner, output: p.out };
  }

  return { start, read, settle, write, stop, list, stopAll, log };
}

/** A shell starts children of its own: stop the whole tree, not just the shell. */
function killTree(p) {
  return new Promise((resolve) => {
    const pid = p.child.pid;
    if (!pid) { resolve(); return; }
    if (process.platform === 'win32') {
      execFile(taskkillPath() ?? 'taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 }, () => { if (p.exitCode === null) p.exitCode = -1; resolve(); });
    } else {
      try { process.kill(-pid, 'SIGTERM'); } catch { try { p.child.kill('SIGTERM'); } catch { /* gone */ } }
      if (p.exitCode === null) p.exitCode = -1;
      resolve();
    }
  });
}
