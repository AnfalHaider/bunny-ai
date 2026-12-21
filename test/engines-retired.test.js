import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { del, json, post, put, startApp } from './helpers.js';
import { createSessionStore } from '../src/server/sessions.js';
import { ENGINES_RETIRED, ENGINES_RETIRED_DEFAULT, leftovers, moveEngineChat, moveEngineChats, removeLeftovers, movedLine } from '../src/server/enginesRetired.js';

// ENGINES-OUT-1 (0.1.19): Claude Code and Codex are hidden; their chats move to Bunny's engine; the downloaded programs and the Claude sign-in are deleted only on a click.
// Every folder here is an invented temp profile.

const seedEngineChat = async (dir, from = 'claude-code') => {
  const store = createSessionStore({ dir: join(dir, 'sessions') });
  const s = await store.create({ title: 'Old engine chat', folder: dir, workMode: 'code' });
  await store.append(s.id, { role: 'user', content: 'hello' });
  await store.append(s.id, { role: 'assistant', content: 'hi' });
  await store.update(s.id, { engine: { id: from, auth: 'account', rules: 'bunny', sessionId: 'engine-session-1' } });
  return { store, id: s.id };
};
const fakeEngineFiles = async (dir) => {
  await mkdir(join(dir, 'engines', 'claude-code', '1.2.3'), { recursive: true });
  await writeFile(join(dir, 'engines', 'claude-code', '1.2.3', 'claude.exe'), 'x'.repeat(2000));
  await mkdir(join(dir, 'engines', 'claude-code', 'account', 'home'), { recursive: true });
  await writeFile(join(dir, 'engines', 'claude-code', 'account', 'home', 'token.json'), '{}');
  await mkdir(join(dir, 'engines', 'codex', '0.9.0'), { recursive: true });
  await writeFile(join(dir, 'engines', 'codex', '0.9.0', 'codex.exe'), 'y'.repeat(500));
  await writeFile(join(dir, 'engines', 'record.json'), '[]');
};

test('the switch is fixed in code and on by default', () => {
  assert.equal(ENGINES_RETIRED, true);
  assert.equal(ENGINES_RETIRED_DEFAULT, true);
});

test('a chat on Claude Code or Codex moves to Bunny\'s engine with the hand-over owed and one plain line; Bunny chats are left alone', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-retired-'));
  const { store, id } = await seedEngineChat(dir, 'claude-code');
  const other = await seedEngineChat(dir, 'codex');
  const plain = await store.create({ title: 'Plain chat' });
  assert.equal(await moveEngineChats({ sessions: store }), 2);
  for (const [cid, from] of [[id, 'claude-code'], [other.id, 'codex']]) {
    const s = await store.get(cid);
    assert.equal(s.engine.id, 'bunny');
    assert.equal(s.engine.from, from);
    assert.equal(s.engine.handoverPending, true);
    assert.equal(s.engine.sessionId, undefined, "the engine's own session id is dropped");
    assert.equal(s.messages.length, 3, 'the transcript stays, plus one line');
    const line = s.messages.at(-1);
    assert.equal(line.kind, 'engine-switch');
    assert.equal(line.to, 'bunny');
    assert.match(line.content, /no longer part of Bunny; this chat continues on Bunny's engine/);
    assert.match(line.content, from === 'codex' ? /^\(Codex /u : /^\(Claude Code /u);
  }
  assert.equal((await store.get(plain.id)).engine, undefined);
  assert.equal(await moveEngineChats({ sessions: store }), 0, 'a second start moves nothing and adds no second line');
  assert.equal((await store.get(id)).messages.length, 3);
  assert.equal(movedLine('codex'), "Codex is no longer part of Bunny; this chat continues on Bunny's engine.");
  const again = await store.get(id);
  assert.equal(await moveEngineChat(store, again), again, 'a chat that is already on Bunny comes back unchanged');
});

test('starting the app moves engine chats; the engine routes, the switch and the settings are refused; nothing is listed', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-retired-app-'));
  const { id } = await seedEngineChat(dataDir);
  const { base } = await startApp(t, { dataDir, enginesRetired: true });
  const s = (await json(base, `/api/sessions/${id}`)).body;
  assert.equal(s.engine.id, 'bunny');
  assert.equal(s.engine.handoverPending, true);
  assert.equal(s.messages.at(-1).kind, 'engine-switch');

  const list = (await json(base, '/api/engines')).body;
  assert.equal(list.retired, true);
  assert.deepEqual(list.engines, []);
  assert.equal(list.leftovers.any, false);

  for (const [res, what] of [
    [await post(base, '/api/engines/claude-code/download', {}), 'download'],
    [await post(base, '/api/engines/claude-code/signin', {}), 'sign-in'],
    [await post(base, '/api/engines/codex/download', {}), 'codex download'],
    [await del(base, '/api/engines/codex'), 'remove'],
    [await put(base, '/api/settings', { engine: 'claude-code' }), 'settings engine'],
    [await put(base, '/api/settings', { useBunnyEngine: false }), 'settings useBunnyEngine'],
    [await put(base, '/api/settings', { engines: { codex: { enabled: true } } }), 'settings engines'],
    [await post(base, `/api/sessions/${id}/engine`, { to: 'codex' }), 'switch to codex'],
    [await json(base, `/api/sessions/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ engine: { id: 'claude-code' } }) }), 'a chat PATCH to an engine'],
  ]) {
    assert.equal(res.status, 410, what);
    assert.equal(res.body.code, 'engine.retired', what);
  }
});

test('the clean-up lists what it will delete and deletes nothing without the confirming click', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-retired-clean-'));
  await fakeEngineFiles(dataDir);
  await writeFile(join(dataDir, 'keepme.txt'), 'the owner\'s other data');
  const { base } = await startApp(t, { dataDir, enginesRetired: true });
  const found = (await json(base, '/api/engines')).body.leftovers;
  assert.equal(found.any, true);
  assert.equal(found.signIn, true);
  assert.deepEqual(found.programs.map((p) => p.id).sort(), ['claude-code', 'codex']);
  assert.ok(found.bytes >= 2500);

  const no = await post(base, '/api/engines/cleanup', {});
  assert.equal(no.status, 400);
  assert.equal(no.body.code, 'engine.cleanupConfirm');
  const noStr = await post(base, '/api/engines/cleanup', { confirm: 'true' });
  assert.equal(noStr.status, 400, 'only the boolean true counts');
  assert.ok(existsSync(join(dataDir, 'engines', 'claude-code', 'account', 'home', 'token.json')), 'nothing was deleted');

  const yes = await post(base, '/api/engines/cleanup', { confirm: true });
  assert.equal(yes.status, 200);
  assert.equal(yes.body.ok, true);
  assert.equal(existsSync(join(dataDir, 'engines')), false);
  assert.equal(await readFile(join(dataDir, 'keepme.txt'), 'utf8'), "the owner's other data", 'nothing outside the engines folder is touched');
  assert.equal((await json(base, '/api/engines')).body.leftovers.any, false);
  assert.equal((await post(base, '/api/engines/cleanup', { confirm: true })).status, 200, 'a second click with nothing left is fine');
});

test('the clean-up runs the Claude sign-out first, then removes the folder; a failing sign-out does not stop it', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-retired-signout-'));
  await fakeEngineFiles(dataDir);
  const calls = [];
  await removeLeftovers({ dataDir, signOut: async (id) => { calls.push([id, existsSync(join(dataDir, 'engines', 'claude-code', 'account'))]); throw new Error('no program'); } });
  assert.deepEqual(calls, [['claude-code', true]], 'sign-out ran once, while the sign-in still existed');
  assert.equal(existsSync(join(dataDir, 'engines')), false);
  assert.equal((await leftovers({ dataDir })).any, false);
});
