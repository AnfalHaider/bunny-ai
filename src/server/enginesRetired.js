/**
 * ENGINES-OUT-1 (0.1.19, the owner's go 2026-12-21): the Claude Code and Codex engines are hidden, and nothing can start one.
 * ENGINES_RETIRED is a fixed switch in code: not a setting, not something a person or a device can change. The engine code stays for one release.
 *
 *   moveEngineChats   every chat that was on Claude Code or Codex continues on Bunny's own engine, through the existing hand-over (handoverPending), with one plain line in the chat
 *   leftovers         what the engines left in the profile (the downloaded programs and the Claude sign-in), so the clean-up can say exactly what it deletes
 *   removeLeftovers   deletes them: only on a click in the window, never by itself; Claude's own sign-out runs first while its program is still there
 */
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { removeTree } from './toolInstall.js';

export const ENGINES_RETIRED = true;
/** What the app uses. Only a test that runs the old engine code (BUNNY_FAKE_UPSTREAM=1 together with BUNNY_TEST_ENGINES=1, or createApp's own option) turns it off; a real profile cannot. */
export const ENGINES_RETIRED_DEFAULT = !(process.env.BUNNY_FAKE_UPSTREAM === '1' && process.env.BUNNY_TEST_ENGINES === '1');
export const ENGINE_NAMES = Object.freeze({ 'claude-code': 'Claude Code', codex: 'Codex' });
export const movedLine = (from) => `${ENGINE_NAMES[from] ?? 'The engine'} is no longer part of Bunny; this chat continues on Bunny's engine.`;

/** One chat: if it is on an engine, it continues on Bunny's own, through the hand-over, with one plain line. Returns the chat as it is now (the same object when nothing moved). */
export async function moveEngineChat(sessions, session) {
  const from = session?.engine?.id;
  if (!session || !ENGINE_NAMES[from]) return session;
  // the transcript and checkpoints stay; the engine's own session id is dropped (the patch replaces the whole engine record)
  const updated = await sessions.update(session.id, { engine: { id: 'bunny', from, handoverPending: true, switchedAt: new Date().toISOString() } });
  await sessions.append(session.id, { role: 'assistant', kind: 'engine-switch', content: `(${movedLine(from)})`, from, to: 'bunny', retired: true });
  return updated;
}

/** Move every chat that is on an engine. Safe at every start: a chat that already moved is left alone. Returns how many moved. */
export async function moveEngineChats({ sessions }) {
  let moved = 0;
  for (const row of await sessions.list({ includeArchived: true })) {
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
const exists = async (p) => { try { await stat(p); return true; } catch { return false; } };

/** What is on this PC: { programs: [{id, name, bytes}], signIn: boolean, bytes, any } */
export async function leftovers({ dataDir }) {
  const root = join(dataDir, 'engines');
  const programs = [];
  for (const id of Object.keys(ENGINE_NAMES)) {
    const dir = join(root, id);
    if (!(await exists(dir))) continue;
    const bytes = await sizeOf(dir);
    // the sign-in alone (a folder with only an account home) is counted below, not as a program
    const onlyAccount = id === 'claude-code' && (await readdir(dir).catch(() => [])).every((n) => n === 'account');
    if (!onlyAccount) programs.push({ id, name: ENGINE_NAMES[id], bytes });
  }
  const signIn = await exists(join(root, 'claude-code', 'account'));
  const bytes = await sizeOf(root);
  return { programs, signIn, bytes, any: programs.length > 0 || signIn || bytes > 0 };
}

/** The clean-up. `signOut` is engines.signOut: it runs Claude's own sign-out while its program still exists, then removes the sign-in folder. Nothing outside <data>/engines is touched. */
export async function removeLeftovers({ dataDir, signOut = null }) {
  const before = await leftovers({ dataDir });
  if (before.signIn && signOut) await signOut('claude-code').catch(() => {}); // the folder is removed below anyway
  await removeTree(join(dataDir, 'engines'));
  return { ok: true, removed: before };
}
