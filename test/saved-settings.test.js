/**
 * The four files that decide what Bunny may do or where it connects: when one is damaged it is left in place, a copy is kept, Bunny stays careful
 * until the person chooses, and nothing is written over it. Every file here is in a temp folder of its own, and every value is invented.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as realFs from 'node:fs/promises';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { createGuardedFile, isList, isObject } from '../src/server/jsonFile.js';
import { createRecovery, safeSettings, settingsShape } from '../src/server/recovery.js';
import { createHookStore } from '../src/server/hooks.js';
import { createLocalModels } from '../src/server/localModels.js';
import { createWorkspace } from '../src/server/workspace.js';
import { loadable } from '../electron/browserViews.js';
import { isOwnServer } from '../src/server/ownAddress.js';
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
    else assert.equal((await post(base, store === 'providers' ? '/api/providers/custom' : '/api/providers/anthropic/connect', { apiKey: `sk-${'0'.repeat(20)}` })).status, 409, name);
    assert.equal(await text(dir, name), '[{');
  }
});

test('with damaged settings a chat set to Auto asks, and no scheduled task can be run', async (t) => {
  const dir = await damagedProfile(t);
  const work = await folder(t);
  let calls = 0;
  const model = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      calls += 1;
      const delta = calls === 1 ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'write_file', arguments: JSON.stringify({ path: 'one.txt', content: '1' }) } }] } : { content: 'done' };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => model.close(r)));
  const { base } = await startApp(t, { dataDir: dir, fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: `sk-${'0'.repeat(20)}`, baseUrl: `http://127.0.0.1:${model.address().port}/v1` });
  const { body: chat } = await post(base, '/api/sessions', { title: 'a' });
  for (const [key, value] of [['permissionMode', 'auto'], ['folder', work]]) {
    await fetch(`${base}/api/sessions/${chat.id}/setting/${key}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  }
  const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'write', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let seen = '';
  let asked = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    seen += decoder.decode(value, { stream: true });
    const card = !asked && /event: permission\ndata: (.*)\n/.exec(seen);
    if (card) { asked += 1; await post(base, `/api/sessions/${chat.id}/permission/${JSON.parse(card[1]).id}`, { allowed: false }); }
  }
  assert.equal(asked, 1);
  assert.deepEqual(await readdir(work), []);

  const task = await post(base, '/api/schedules', { name: 'n', prompt: 'p', every: 'day', at: '09:00' });
  if (task.status < 300) assert.equal((await post(base, `/api/schedules/${task.body.id}/run`, {})).body.code, 'settings.unreadable');
});

test('while hooks cannot be read, a run is not recorded and the file is left as it was', async (t) => {
  const dir = await folder(t);
  const file = join(dir, 'hooks.json');
  await writeFile(file, '[{');
  const hooks = createHookStore({ file });
  assert.deepEqual(await hooks.forEvent('chat.created'), []);
  assert.equal(await hooks.markRun('00000000-0000-0000-0000-000000000000', 'out'), null);
  assert.equal(await text(dir, 'hooks.json'), '[{');
});

test('no hook of the good copy runs or is recorded while the file is damaged', async (t) => {
  const dir = await folder(t);
  const good = JSON.stringify([{ id: '11111111-1111-1111-1111-111111111111', name: 'n', event: 'chat.created', command: 'echo ran', enabled: true }]);
  await writeFile(join(dir, 'hooks.json'), '[{');
  await writeFile(join(dir, 'hooks.json.lastgood'), good);
  const { base } = await startApp(t, { dataDir: dir });
  await post(base, '/api/sessions', { title: 'a' });
  assert.equal(await text(dir, 'hooks.json'), '[{');
  assert.equal(await text(dir, 'hooks.json.lastgood'), good);
});

// built from pieces, so that no scanner takes this file to hold a key
const KEY = ['sk', 'invented', '0123456789abcdef'].join('-');

test('the copies hold no key from a connection, and no answer of the app repeats what a damaged file holds', async (t) => {
  const dir = await folder(t);
  const first = await startApp(t, { dataDir: dir });
  await connectProvider(first.base);
  await post(first.base, '/api/providers/openai/connect', { apiKey: KEY });
  await put(first.base, '/api/settings', { theme: 'dark' });
  for (const name of (await readdir(dir)).filter((n) => n.includes('.lastgood'))) assert.doesNotMatch(await text(dir, name), new RegExp(KEY), name);

  await writeFile(join(dir, 'settings.json'), `{"instructions":"${KEY}"`);
  const { base } = await startApp(t, { dataDir: dir });
  for (const path of ['/api/store-recovery', '/api/settings', '/api/hooks', '/api/store-notices', '/api/permission-rules']) {
    const answer = await fetch(`${base}${path}`);
    assert.doesNotMatch(await answer.text(), new RegExp(KEY), path);
  }
});

test("Bunny's file tools cannot read the copies, also from a folder that holds the data folder", async (t) => {
  const root = await folder(t);
  const data = join(root, 'data');
  await mkdir(data);
  for (const name of ['settings.json.lastgood', 'settings.json.unreadable-2026-01-01-000000']) await writeFile(join(data, name), KEY);
  const ws = createWorkspace(root, { protect: [data] });
  for (const name of ['settings.json.lastgood', 'settings.json.unreadable-2026-01-01-000000']) await assert.rejects(ws.run('read_file', { path: `data/${name}` }), undefined, name);
});

test("the band's buttons: a plain request is refused, and the browser panel may not open Bunny's own pages", async (t) => {
  const dir = await damagedProfile(t);
  const { base } = await startApp(t, { dataDir: dir, folderPickerOnly: true });
  assert.equal((await post(base, '/api/store-recovery', { store: 'settings', choice: 'fresh', loseOld: true })).status, 403);
  assert.equal(isOwnServer(`${base}/`), true); // electron/browserViews.js loads no page for which this is true
  assert.equal(await text(dir, 'settings.json'), HALF);
});

test('computer use is not offered while any of the four files cannot be read', { skip: process.platform !== 'win32' }, async (t) => {
  for (const damaged of [false, true]) {
    const dir = await folder(t);
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ aiComputerUse: true, autoJudgeEnabled: false }));
    if (damaged) await writeFile(join(dir, 'hooks.json'), '[{');
    const offered = [];
    let calls = 0;
    const model = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
        offered.push(...(JSON.parse(raw).tools ?? []).map((x) => x.function.name));
        calls += 1;
        const delta = calls === 1 ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'find_tools', arguments: JSON.stringify({ names: ['computer_screenshot'] }) } }] } : { content: 'done' };
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise((r) => model.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => model.close(r)));
    const { base } = await startApp(t, { dataDir: dir, fake: false });
    await post(base, '/api/providers/openai/connect', { apiKey: KEY, baseUrl: `http://127.0.0.1:${model.address().port}/v1` });
    const { body: chat } = await post(base, '/api/sessions', { title: 'a' });
    const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'look at the screen', providerId: 'openai', model: 'gpt-4o' }) });
    await res.text();
    assert.equal(offered.includes('computer_screenshot'), !damaged, `damaged: ${damaged}`);
  }
});

test('a connection of your own stays in the saved list while its definitions cannot be read', async (t) => {
  const dir = await folder(t);
  const mine = { id: 'custom-invented', baseUrl: 'http://127.0.0.1:9/v1', maskedKey: '', keyVerified: false, connectedAt: '2026-01-01T00:00:00.000Z' };
  await writeFile(join(dir, 'connections.json'), JSON.stringify([mine]));
  await writeFile(join(dir, 'custom-providers.json'), '[{');
  const { base } = await startApp(t, { dataDir: dir });
  assert.equal((await post(base, '/api/providers/anthropic/connect', { apiKey: KEY })).status, 409);
  for (const name of ['connections.json', 'connections.json.lastgood']) assert.match(await text(dir, name), /custom-invented/, name);
});

test('a setting of the wrong type is refused and not saved', async (t) => {
  const { base, dataDir } = await startApp(t);
  const answer = await put(base, '/api/settings', { memoryEnabled: 'no' });
  assert.equal(answer.status, 400);
  assert.equal(answer.body.code, 'settings.badValue');
  assert.doesNotMatch(await readFile(join(dataDir, 'settings.json'), 'utf8'), /memoryEnabled/);
});

test('with connections or your own providers unreadable, nothing is connected, sent, removed or signed out', async (t) => {
  for (const name of ['connections.json', 'custom-providers.json']) {
    const dir = await folder(t);
    await writeFile(join(dir, name), '[{');
    let asked = 0;
    const theirs = createServer((req, res) => { asked += 1; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); });
    await new Promise((r) => theirs.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => theirs.close(r)));
    const { base } = await startApp(t, { dataDir: dir, probe: null, discover: null });
    const before = (await json(base, '/api/providers')).body;
    const add = await post(base, '/api/providers/custom', { name: 'Invented', baseUrl: `http://127.0.0.1:${theirs.address().port}/v1`, apiKey: KEY });
    assert.equal(add.status, 409, name);
    assert.equal((await fetch(`${base}/api/providers/custom-invented`, { method: 'DELETE' })).status, 409, name);
    assert.equal(asked, 0, name);
    assert.deepEqual((await json(base, '/api/providers')).body.map((p) => [p.id, p.status]), before.map((p) => [p.id, p.status]), name);
    assert.equal((await post(base, '/api/providers/openai/connect', { apiKey: KEY })).status, 409, name);
    assert.equal((await post(base, '/api/providers/openai/disconnect', {})).status, 409, name);
  }
});

test('a held file is not tried again at once', async (t) => {
  const dir = await folder(t);
  await mkdir(join(dir, 'hooks.json')); // a folder where the file should be: it cannot be opened
  let clock = 1000;
  const recovery = createRecovery({ dataDir: dir, now: () => clock });
  assert.equal((await recovery.read('hooks')).state, 'held');
  await rm(join(dir, 'hooks.json'), { recursive: true });
  await writeFile(join(dir, 'hooks.json'), '[]');
  assert.equal((await recovery.read('hooks')).state, 'held');
  clock += 60_000;
  assert.equal((await recovery.read('hooks')).state, 'ok');
});

test("the browser pane does not load Bunny's own page", async (t) => {
  const { base } = await startApp(t);
  const { port } = new URL(base);
  for (const url of [base, `${base}/src/ui/index.html`, `http://localhost:${port}/`, `http://[::1]:${port}/`]) assert.equal(loadable(url, port), false, url);
});

test('without a good copy, Bunny does not pick an online model by itself', async (t) => {
  const dir = await damagedProfile(t, { good: false });
  const { base } = await startApp(t, { dataDir: dir });
  const model = await connectProvider(base);
  const { body: chat } = await post(base, '/api/sessions', { title: 'a' });
  const send = (extra) => fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hi', providerId: 'anthropic', model, ...extra }) });
  for (const extra of [{ auto: true }, { standIn: true }, { fellBackFrom: 'another' }]) {
    const res = await send(extra);
    assert.equal(res.status, 400, JSON.stringify(extra));
    assert.equal((await res.json()).code, 'model.choose');
  }
  const picked = await send({});
  assert.equal(picked.status, 200);
  await picked.text();
});

test('while any of the four waits, Auto asks; the other modes change only for settings', async (t) => {
  for (const [name, store] of [['settings.json', 'settings'], ['hooks.json', 'hooks'], ['connections.json', 'connections'], ['custom-providers.json', 'providers']]) {
    const dir = await folder(t);
    const recovery = createRecovery({ dataDir: dir });
    assert.equal(recovery.mode('auto'), 'auto', name);
    await writeFile(join(dir, name), '[{');
    await recovery.read(store);
    assert.deepEqual(['auto', 'smart', 'plan', 'ask'].map(recovery.mode), ['ask', 'ask', 'plan', 'ask'], name);
    assert.equal(recovery.mode('accept'), store === 'settings' ? 'ask' : 'accept', name);
  }
});

// With the connection list unreadable no online provider is connected, so that chat runs on Bunny's own model on this PC (stand-ins for both).
for (const name of ['settings.json', 'hooks.json', 'connections.json', 'custom-providers.json']) {
  const onThisPc = name === 'connections.json';
  test(`a chat set to Auto shows a card while ${name} cannot be read`, async (t) => {
    const dir = await folder(t);
    const work = await folder(t);
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false }));
    const keys = new Map();
    const secretStore = { get: async (k) => keys.get(k) ?? null, set: async (k, v) => { keys.set(k, v); }, delete: async (k) => { keys.delete(k); } };
    let calls = 0;
    const model = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
        calls += 1;
        const delta = calls === 1 ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'write_file', arguments: JSON.stringify({ path: 'one.txt', content: '1' }) } }] } : { content: 'done' };
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise((r) => model.listen(0, '127.0.0.1', r));
    t.after(() => new Promise((r) => model.close(r)));
    const url = `http://127.0.0.1:${model.address().port}/v1`;
    let local = {};
    if (onThisPc) {
      await writeFile(join(dir, 'local-models.json'), JSON.stringify({ installed: true, models: { 'qwen3-4b': { state: 'ready' } } }));
      const had = process.env.BUNNY_FAKE_LOCAL_URL;
      process.env.BUNNY_FAKE_LOCAL_URL = url;
      t.after(() => { if (had === undefined) delete process.env.BUNNY_FAKE_LOCAL_URL; else process.env.BUNNY_FAKE_LOCAL_URL = had; });
      local = { localModels: createLocalModels({ dataDir: dir, fake: true }) };
    } else {
      const first = await startApp(t, { dataDir: dir, fake: false, secretStore });
      await post(first.base, '/api/providers/openai/connect', { apiKey: KEY, baseUrl: url });
    }
    await writeFile(join(dir, name), '[{');
    const { base } = await startApp(t, { dataDir: dir, fake: false, secretStore, ...local });
    const { body: chat } = await post(base, '/api/sessions', { title: 'a' });
    for (const [key, value] of [['permissionMode', 'auto'], ['folder', work]]) {
      await fetch(`${base}/api/sessions/${chat.id}/setting/${key}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
    }
    const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'write', providerId: onThisPc ? 'bunny-local' : 'openai', model: onThisPc ? 'qwen3-4b' : 'gpt-4o', workMode: 'code' }) });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let seen = '';
    let asked = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      seen += decoder.decode(value, { stream: true });
      const card = !asked && /event: permission\ndata: (.*)\n/.exec(seen);
      if (card) { asked += 1; await post(base, `/api/sessions/${chat.id}/permission/${JSON.parse(card[1]).id}`, { allowed: false }); }
    }
    assert.equal(asked, 1);
    assert.deepEqual(await readdir(work), []);
  });
}
