/**
 * The four files that decide what Bunny may do or where it connects: when one is damaged it is left in place, a copy is kept, Bunny stays careful
 * until the person chooses, and nothing is written over it. Every file here is in a temp folder of its own, and every value is invented.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as realFs from 'node:fs/promises';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createGuardedFile, isList, isObject } from '../src/server/jsonFile.js';
import { safeSettings, settingsShape } from '../src/server/recovery.js';
import { startApp, connectProvider, json, post, put } from './helpers.js';

const HALF = '{"permissionRules":{"global":[{"kind":"command"';
const RULES = { global: [{ id: 'r_deny', kind: 'command', pattern: 'del *', effect: 'deny' }, { id: 'r_allow', kind: 'command', pattern: 'npm *', effect: 'allow' }], folders: {} };

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-settings-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}
const named = async (dir, part) => (await readdir(dir)).filter((n) => n.includes(part)).sort();
const text = (dir, name) => readFile(join(dir, name), 'utf8');

test('a damaged file stays where it is and is copied once, however often it is read', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'settings.json');
  await writeFile(file, HALF);
  const disk = createGuardedFile({ file, shape: isObject });
  assert.equal((await disk.read()).state, 'damaged');
  assert.equal((await disk.read()).state, 'damaged');
  assert.equal(await text(dir, 'settings.json'), HALF);
  const copies = await named(dir, '.unreadable-');
  assert.equal(copies.length, 1);
  assert.equal(await text(dir, copies[0]), HALF);
});

test('a sound read keeps a good copy, and a file that cannot be opened is not damaged', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'hooks.json');
  await writeFile(file, '[{"id":"one"}]');
  await createGuardedFile({ file, shape: isList }).read();
  assert.equal(await text(dir, 'hooks.json.lastgood'), '[{"id":"one"}]');
  const held = { ...realFs, readFile: async (path, ...rest) => { if (path === file) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return realFs.readFile(path, ...rest); } };
  assert.equal((await createGuardedFile({ file, shape: isList, fs: held }).read()).state, 'held');
  assert.deepEqual(await named(dir, '.unreadable-'), []);
});

test('with the copy failing, nothing writes over the damaged file without a second yes', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'connections.json');
  await writeFile(file, '[{');
  const noCopy = { ...realFs, open: async (path, ...rest) => { if (String(path).includes('.unreadable-')) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return realFs.open(path, ...rest); } };
  const disk = createGuardedFile({ file, shape: isList, fs: noCopy });
  assert.deepEqual([(await disk.read()).state, (await disk.read()).kept], ['damaged', false]);
  await assert.rejects(disk.replace([], {}), { code: 'recovery.noCopy' });
  assert.equal(await text(dir, 'connections.json'), '[{');
  await disk.replace([], { loseOld: true });
  assert.equal(await text(dir, 'connections.json'), '[]');
});

test('a key of the wrong type is damage, not the defaults', () => {
  assert.equal(settingsShape({ theme: 'dark', helpersEnabled: false, allowlist: [] }), true);
  for (const wrong of [{ permissionRules: 'none' }, { allowlist: 'all' }, { helpersEnabled: 'no' }, { confineCommands: true }]) assert.equal(settingsShape(wrong), false, JSON.stringify(wrong));
});

test('the careful settings: asks, keeps the blocking rules, drops the allowing ones, switches the rest off', () => {
  const safe = safeSettings({ theme: 'dark', permissionRules: RULES, defaultPermissionMode: 'auto', computerUseEnabled: true, memoryEnabled: true, helpersEnabled: true });
  assert.equal(safe.theme, 'dark');
  assert.equal(safe.defaultPermissionMode, 'ask');
  assert.deepEqual(safe.permissionRules.global.map((r) => r.id), ['r_deny']);
  assert.deepEqual([safe.computerUseEnabled, safe.memoryEnabled, safe.searchChats, safe.pcSearchEnabled, safe.customToolsEnabled], [false, false, false, false, false]);
  assert.equal(safe.helpersEnabled, true); // what the person had, from the good copy
  const none = safeSettings(null);
  assert.deepEqual([none.confineCommands, none.helpersEnabled, none.connectorsEnabled, none.skillsEnabled, none.fallbackWhenBusy, none.folderRulesEnabled, none.autoUpdate], ['always', false, false, false, false, false, false]);
  assert.deepEqual([none.autoContinueSteps, none.autoContinueMinutes, none.scheduledContinueSteps, none.scheduledContinueMinutes], [0, 0, 0, 0]);
});

async function damagedProfile(t, { good = true, name = 'settings.json', content = HALF } = {}) {
  const dir = await folder(t);
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false, theme: 'dark', permissionRules: RULES }));
  if (name !== 'settings.json') await writeFile(join(dir, name), '[]');
  if (good) await startApp(t, { dataDir: dir }); // one sound start makes the good copy
  else await rm(join(dir, `${name}.lastgood`), { force: true });
  await writeFile(join(dir, name), content);
  return dir;
}

test('damaged settings: kept, said, nothing saved, and still careful after a restart', async (t) => {
  const dir = await damagedProfile(t);
  for (let start = 0; start < 2; start += 1) {
    const { base } = await startApp(t, { dataDir: dir });
    const told = (await json(base, '/api/store-recovery')).body;
    assert.deepEqual(told.stores.map((s) => [s.store, Boolean(s.copyFrom), s.kept]), [['settings', true, true]]);
    const saved = await put(base, '/api/settings', { theme: 'light' });
    assert.equal(saved.status, 409);
    assert.equal(saved.body.code, 'settings.unreadable');
    const settings = (await json(base, '/api/settings')).body;
    assert.equal(settings.defaultPermissionMode, 'ask');
    assert.deepEqual(settings.permissionRules.global.map((r) => r.id), ['r_deny']);
    assert.equal(await text(dir, 'settings.json'), HALF);
  }
});

test('restore brings the rules back; start fresh clears the state', async (t) => {
  const restored = await damagedProfile(t);
  const first = await startApp(t, { dataDir: restored });
  assert.equal((await post(first.base, '/api/store-recovery', { store: 'settings', choice: 'restore' })).status, 200);
  assert.deepEqual((await json(first.base, '/api/store-recovery')).body.stores, []);
  assert.deepEqual((await json(first.base, '/api/settings')).body.permissionRules.global.map((r) => r.id), ['r_deny', 'r_allow']);

  const fresh = await damagedProfile(t, { good: false });
  const second = await startApp(t, { dataDir: fresh });
  assert.equal((await post(second.base, '/api/store-recovery', { store: 'settings', choice: 'restore' })).status, 409);
  assert.equal((await post(second.base, '/api/store-recovery', { store: 'settings', choice: 'fresh' })).status, 200);
  assert.deepEqual((await json(second.base, '/api/store-recovery')).body.stores, []);
  assert.equal((await put(second.base, '/api/settings', { theme: 'light' })).status, 200);
  assert.equal((await named(fresh, 'settings.json.unreadable-')).length, 1);
});

test('the choice cannot be made over plain HTTP in the desktop app', async (t) => {
  const dir = await damagedProfile(t);
  const { base } = await startApp(t, { dataDir: dir, folderPickerOnly: true });
  assert.equal((await post(base, '/api/store-recovery', { store: 'settings', choice: 'fresh' })).status, 403);
  assert.equal(await text(dir, 'settings.json'), HALF);
});

test('damaged hooks, connections and providers are not dropped or written over', async (t) => {
  for (const [name, store] of [['hooks.json', 'hooks'], ['connections.json', 'connections'], ['custom-providers.json', 'providers']]) {
    const dir = await damagedProfile(t, { name, content: '[{' });
    const { base } = await startApp(t, { dataDir: dir });
    assert.deepEqual((await json(base, '/api/store-recovery')).body.stores.map((s) => s.store), [store], name);
    if (store === 'hooks') assert.equal((await post(base, '/api/hooks', { name: 'n', event: 'chat.created', command: 'echo 1' })).status, 409);
    else assert.equal((await post(base, '/api/providers/anthropic/connect', { apiKey: 'sk-test-000000000000' })).status, 409, name);
    assert.equal(await text(dir, name), '[{');
  }
});

test('with damaged settings a chat set to Auto asks', async (t) => {
  const dir = await damagedProfile(t);
  const { base } = await startApp(t, { dataDir: dir });
  const model = await connectProvider(base);
  const chat = (await post(base, '/api/sessions', { providerId: 'anthropic', model, permissionMode: 'auto' })).body;
  const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hi' }) });
  assert.match(await res.text(), /event: done/);
});
