/**
 * ENGINES-OUT (0.1.19, the owner's go 2026-12-21: "0.1.19 should be the complete update, dont leave anything out."): Claude Code and Codex are gone from Bunny. This is all that is left of them:
 *
 *   moveEngineChats   every chat that was on Claude Code or Codex continues on Bunny's own engine, through the hand-over (handover.js), with one plain line in the chat
 *   leftovers         what the engines left in the profile (the downloaded programs and the Claude sign-in), so the screen says exactly what it will delete
 *   cleanUp           deletes them, only when the person presses the button: Claude's own sign-out runs first (the one call kept), then <data>/engines is removed
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { killTree, minimalEnv } from './process.js';
import { removeTree } from './toolInstall.js';

export const ENGINE_NAMES = Object.freeze({ 'claude-code': 'Claude Code', codex: 'Codex' });
/** The line a moved chat gets (Design's drawing, the owner's "approve as drawn"). */
export const movedLine = (from) => `${from === 'codex' ? 'Codex CLI' : 'Claude Code'} is no longer part of Bunny. This chat now runs on Bunny's own engine.`;

/** One chat: if it is on an engine, it continues on Bunny's own, through the hand-over, with one plain line. Returns the chat as it is now (the same object when nothing moved). */
export async function moveEngineChat(sessions, session) {
  const from = session?.engine?.id;
  if (!session || !ENGINE_NAMES[from]) return session;
  // the transcript and checkpoints stay; the engine's own session id is dropped (the patch replaces the whole engine record)
  const updated = await sessions.update(session.id, { engine: { id: 'bunny', from, handoverPending: true, switchedAt: new Date().toISOString() } });
  await sessions.append(session.id, { role: 'assistant', kind: 'engine-switch', content: movedLine(from), from, to: 'bunny', retired: true });
  return updated;
}

/** Move every chat that is on an engine. Safe at every start: a chat that already moved is left alone. Returns how many moved. */
export async function moveEngineChats({ sessions }) {
  let moved = 0;
  for (const row of await sessions.list({ includeArchived: true })) {
    if (!ENGINE_NAMES[row.engineId]) continue;
    let session;
    try { session = await sessions.get(row.id); } catch { continue; }
    if (!ENGINE_NAMES[session?.engine?.id]) continue;
    try { await moveEngineChat(sessions, session); moved += 1; } catch { /* the chat is moved when it is next opened or sent to */ }
  }
  return moved;
}

async function sizeOf(dir) {
  let total = 0;
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += await sizeOf(p);
    else { try { total += (await stat(p)).size; } catch { /* gone */ } }
  }
  return total;
}
const isThere = async (p) => { try { await stat(p); return true; } catch { return false; } };

/** What is on this PC: { programs: [{id, name, bytes}], signIn, programBytes, bytes, any }. The sign-in is a folder, not a program. */
export async function leftovers({ dataDir }) {
  const root = join(dataDir, 'engines');
  const programs = [];
  for (const id of Object.keys(ENGINE_NAMES)) {
    const dir = join(root, id);
    if (!(await isThere(dir))) continue;
    const names = await readdir(dir).catch(() => []);
    if (names.every((n) => n === 'account')) continue; // only the sign-in is there
    programs.push({ id, name: ENGINE_NAMES[id], bytes: await sizeOf(dir) - (id === 'claude-code' ? await sizeOf(join(dir, 'account')) : 0) });
  }
  const signIn = await isThere(join(root, 'claude-code', 'account'));
  const bytes = await sizeOf(root);
  const programBytes = programs.reduce((n, p) => n + p.bytes, 0);
  // `small` is true when only small files are left (a record, no program and no sign-in): the screen must not claim a sign-in then
  return { programs, signIn, programBytes, bytes, small: programs.length === 0 && !signIn && bytes > 0, any: programs.length > 0 || signIn || bytes > 0 };
}

const CLAUDE_EXE = 'claude.exe';
const sha256File = (file) => new Promise((resolve, reject) => { const h = createHash('sha256'); createReadStream(file).on('error', reject).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))); });

/**
 * Claude's own sign-out, the one call kept from the engine code: the program Bunny downloaded (and checked by its hash when it was downloaded; checked again here before it runs),
 * started by its full path with the small environment and the account folder as its home, `auth logout`, 20 seconds at most. Returns 'none' (no sign-in on this PC), 'signed-out' or 'failed'.
 */
export async function claudeSignOut({ dataDir, timeoutMs = 20_000, run = null }) {
  const claudeDir = join(dataDir, 'engines', 'claude-code');
  const home = join(claudeDir, 'account', 'home');
  if (!(await isThere(join(claudeDir, 'account')))) return 'none';
  try {
    const current = JSON.parse(await readFile(join(claudeDir, 'current.json'), 'utf8'));
    const exe = join(claudeDir, String(current.version), CLAUDE_EXE);
    if (!/^[\w.-]+$/.test(String(current.version)) || !existsSync(exe)) return 'failed';
    if (typeof current.sha256 !== 'string' || (await sha256File(exe)) !== current.sha256) return 'failed'; // no recorded hash, or the program changed on disk since Bunny checked it: it is not run
    const env = { ...minimalEnv(), NoDefaultCurrentDirectoryInExePath: '1', CLAUDE_CONFIG_DIR: join(home, 'config'), HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') };
    if (run) return (await run({ exe, args: ['auth', 'logout'], cwd: home, env })) === 0 ? 'signed-out' : 'failed';
    return await new Promise((resolve) => {
      const child = execFile(exe, ['auth', 'logout'], { cwd: home, env, windowsHide: true, timeout: 0 }, (err) => { clearTimeout(timer); resolve(err ? 'failed' : 'signed-out'); });
      const timer = setTimeout(() => { killTree(child.pid); resolve('failed'); }, timeoutMs);
      child.stdin?.end();
    });
  } catch { return 'failed'; }
}

/**
 * The clean-up, on the person's click. Signs out of Claude Code first; if that fails nothing is deleted and the answer says so (`anyway: true` is the second button: delete regardless).
 * Nothing outside <data>/engines is touched. Returns { ok, signOut: 'none'|'signed-out'|'failed', removed } or { ok: false, code: 'engine.signoutFailed', removed } (nothing deleted).
 */
export async function cleanUp({ dataDir, anyway = false, signOut = claudeSignOut }) {
  const before = await leftovers({ dataDir });
  const outcome = before.signIn ? await signOut({ dataDir }) : 'none';
  if (outcome === 'failed' && !anyway) return { ok: false, code: 'engine.signoutFailed', signOut: outcome, removed: before };
  await removeTree(join(dataDir, 'engines'));
  return { ok: true, signOut: outcome, removed: before };
}
