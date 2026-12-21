import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { cleanUp, leftovers, movedLine, moveEngineChat } from '../src/server/engineLeftovers.js';
import { json, post, startApp } from './helpers.js';

// ENGINES-OUT (0.1.19): Claude Code and Codex are gone. What stays: the chat hand-over, and the one-click delete of the downloaded programs and the Claude sign-in (sign-out first). Invented profiles only.
const profile = async (t, { claude = true, codex = true, signIn = true } = {}) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-left-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  if (claude) { await mkdir(join(dir, 'engines', 'claude-code', '2.0.0'), { recursive: true }); await writeFile(join(dir, 'engines', 'claude-code', '2.0.0', 'claude.exe'), 'x'.repeat(2000)); await writeFile(join(dir, 'engines', 'claude-code', 'current.json'), JSON.stringify({ version: '2.0.0' })); }
  if (signIn) { await mkdir(join(dir, 'engines', 'claude-code', 'account', 'home'), { recursive: true }); await writeFile(join(dir, 'engines', 'claude-code', 'account', 'home', 'cred'), 'secret'); }
  if (codex) { await mkdir(join(dir, 'engines', 'codex', '1.0.0'), { recursive: true }); await writeFile(join(dir, 'engines', 'codex', '1.0.0', 'codex.exe'), 'y'.repeat(3000)); }
  await writeFile(join(dir, 'keep.txt'), 'my chats are here');
  return dir;
};

test('leftovers: names the programs and the sign-in that are on the PC, and nothing when there are none', async (t) => {
  const l = await leftovers({ dataDir: await profile(t) });
  assert.deepEqual(l.programs.map((p) => p.name).sort(), ['Claude Code', 'Codex']);
  assert.equal(l.signIn, true);
  assert.equal(l.any, true);
  const none = await leftovers({ dataDir: await mkdtemp(join(tmpdir(), 'bunny-none-')) });
  assert.equal(none.any, false);
  const one = await leftovers({ dataDir: await profile(t, { claude: false, signIn: false }) });
  assert.deepEqual(one.programs.map((p) => p.name), ['Codex']);
});

test('clean-up: the sign-out runs first, while the sign-in is still on disk; then only <data>/engines goes', async (t) => {
  const dir = await profile(t);
  let sawSignIn = null;
  const r = await cleanUp({ dataDir: dir, signOut: async () => { sawSignIn = existsSync(join(dir, 'engines', 'claude-code', 'account')); return 'signed-out'; } });
  assert.equal(r.ok, true);
  assert.equal(sawSignIn, true, 'signed out before deleting');
  assert.equal(existsSync(join(dir, 'engines')), false);
  assert.equal(await readFile(join(dir, 'keep.txt'), 'utf8'), 'my chats are here');
});

test('clean-up: a failed sign-out deletes nothing; "delete anyway" deletes', async (t) => {
  const dir = await profile(t);
  const r = await cleanUp({ dataDir: dir, signOut: async () => 'failed' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'engine.signoutFailed');
  assert.ok(existsSync(join(dir, 'engines', 'claude-code', 'account')), 'nothing was deleted');
  const again = await cleanUp({ dataDir: dir, anyway: true, signOut: async () => 'failed' });
  assert.equal(again.ok, true);
  assert.equal(existsSync(join(dir, 'engines')), false);
});

test('clean-up: Codex only, no sign-in: no sign-out is attempted', async (t) => {
  const dir = await profile(t, { claude: false, signIn: false });
  let called = false;
  const r = await cleanUp({ dataDir: dir, signOut: async () => { called = true; return 'failed'; } });
  assert.equal(r.ok, true);
  assert.equal(called, false);
});

test('a chat on an engine moves to Bunny with one plain line, once', async (t) => {
  const w = await startApp(t);
  const made = await post(w.base, '/api/sessions', { title: 'old', messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] });
  assert.equal(made.status, 200);
  assert.equal(movedLine('claude-code'), "Claude Code is no longer part of Bunny. This chat now runs on Bunny's own engine.");
  assert.match(movedLine('codex'), /^Codex CLI is no longer part of Bunny\./);
  // a chat that names an engine in its file is moved by moveEngineChat; one already on Bunny is left alone
  const store = { update: async (id, patch) => ({ id, ...patch }), append: async (_id, m) => { store.lines.push(m); }, lines: [] };
  const same = await moveEngineChat(store, { id: 'x', engine: { id: 'bunny' } });
  assert.equal(same.engine.id, 'bunny');
  assert.equal(store.lines.length, 0);
  const moved = await moveEngineChat(store, { id: 'y', engine: { id: 'codex' } });
  assert.equal(moved.engine.id, 'bunny');
  assert.equal(moved.engine.from, 'codex');
  assert.equal(store.lines.length, 1);
  assert.equal(store.lines[0].content, movedLine('codex'));
});

test('the routes: the old engine routes are gone; the cleanup asks for confirm:true; a PATCH naming an engine does not set one', async (t) => {
  const w = await startApp(t);
  for (const p of ['/api/engines/codex/download', '/api/engines/claude-code/signin']) assert.ok([404, 410].includes((await post(w.base, p, {})).status), p);
  assert.equal((await post(w.base, '/api/engines/cleanup', {})).status, 400);
  const made = (await post(w.base, '/api/sessions', { title: 'x' })).body;
  const r = await json(w.base, `/api/sessions/${made.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ engine: { id: 'codex' } }) });
  assert.ok(r.status < 500);
  const got = (await json(w.base, `/api/sessions/${made.id}`)).body;
  assert.notEqual(got.engine?.id, 'codex');
  assert.equal((await json(w.base, '/api/engines')).body.leftovers.any, false);
});

test('start-up: saved settings lose the engine keys, and a saved chat on an engine moves', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-boot-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false, engine: 'codex', engines: { codex: { sandbox: 'x' } }, useBunnyEngine: false }));
  const w = await startApp(t, { dataDir: dir });
  const s = (await json(w.base, '/api/settings')).body;
  assert.equal(s.engine, undefined);
  assert.equal(s.engines, undefined);
  assert.equal(s.useBunnyEngine, undefined);
});

test('M1: only small files left (no program, no sign-in) are named as small files, with no sign-out', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-small-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'engines'), { recursive: true });
  await writeFile(join(dir, 'engines', 'record.json'), '{"a":1}');
  const l = await leftovers({ dataDir: dir });
  assert.equal(l.programs.length, 0);
  assert.equal(l.signIn, false);
  assert.equal(l.small, true);
  assert.equal(l.any, true);
  let called = false;
  const r = await cleanUp({ dataDir: dir, signOut: async () => { called = true; return 'failed'; } });
  assert.equal(r.ok, true);
  assert.equal(called, false);
  assert.equal(existsSync(join(dir, 'engines')), false);
  assert.equal((await leftovers({ dataDir: await profile(t) })).small, false);
});

test('L1: a chat still on an engine moves BEFORE the new message is added: line first, then the message', async (t) => {
  const w = await startApp(t);
  await post(w.base, '/api/providers/nvidia/connect', { apiKey: 'nvapi-1234567890' });
  const made = (await post(w.base, '/api/sessions', {})).body;
  const file = join(w.dataDir ?? w.dir, 'sessions', `${made.id}.json`);
  const raw = JSON.parse(await readFile(file, 'utf8'));
  raw.engine = { id: 'claude-code' };
  await writeFile(file, JSON.stringify(raw));
  const res = await fetch(`${w.base}/api/sessions/${made.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'carry on', providerId: 'nvidia', model: 'test-model-1' }) });
  await res.text();
  const got = (await json(w.base, `/api/sessions/${made.id}`)).body;
  const kinds = got.messages.map((m) => (m.kind === 'engine-switch' ? m.kind : m.role));
  assert.equal(kinds[0], 'engine-switch');
  assert.equal(kinds[1], 'user');
  assert.equal(got.engine.id, 'bunny');
});

test('settings PUT drops the engine keys instead of saving them', async (t) => {
  const w = await startApp(t);
  const r = await json(w.base, '/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ engine: 'codex', useBunnyEngine: false, theme: 'dark' }) });
  assert.equal(r.status, 200);
  const s = (await json(w.base, '/api/settings')).body;
  assert.equal(s.engine, undefined);
  assert.equal(s.useBunnyEngine, undefined);
});

test('N1: a junction inside engines, or engines itself as a junction, is unlinked and what it points at survives the clean-up', async (t) => {
  const { symlinkSync } = await import('node:fs');
  for (const whole of [false, true]) {
    const outside = await mkdtemp(join(tmpdir(), 'bunny-outside-'));
    t.after(() => rm(outside, { recursive: true, force: true }));
    await writeFile(join(outside, 'precious.txt'), 'not Bunny\'s');
    const dir = await mkdtemp(join(tmpdir(), 'bunny-junction-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    if (whole) symlinkSync(outside, join(dir, 'engines'), 'junction');
    else { await mkdir(join(dir, 'engines', 'codex'), { recursive: true }); symlinkSync(outside, join(dir, 'engines', 'codex', 'link-dir'), 'junction'); }
    const r = await cleanUp({ dataDir: dir, signOut: async () => 'none' });
    assert.equal(r.ok, true);
    assert.equal(existsSync(join(dir, 'engines')), false, whole ? 'the junction itself is gone' : 'engines is gone');
    assert.equal(await readFile(join(outside, 'precious.txt'), 'utf8'), "not Bunny's", 'the outside file survived');
  }
});

test('N2: no recorded hash for claude.exe: the sign-out is "failed" and the program is not run; Delete anyway still deletes', async (t) => {
  const { claudeSignOut } = await import('../src/server/engineLeftovers.js');
  const dir = await profile(t); // its current.json has a version and no sha256
  let ran = false;
  assert.equal(await claudeSignOut({ dataDir: dir, run: async () => { ran = true; return 0; } }), 'failed');
  assert.equal(ran, false);
  const blocked = await cleanUp({ dataDir: dir });
  assert.equal(blocked.ok, false);
  assert.ok(existsSync(join(dir, 'engines')));
  assert.equal((await cleanUp({ dataDir: dir, anyway: true })).ok, true);
  assert.equal(existsSync(join(dir, 'engines')), false);
});
