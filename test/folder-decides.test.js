/**
 * R4: the folder decides. A chat works with file and command tools when it has a folder (or its own copy) AND its stored mode is the
 * mark Bunny's window leaves when the person picks a folder. No device, at any level, picks a folder; no request widens a reply.
 * A scripted provider records every request, so each test reads the tool names the model was really given.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http, { createServer } from 'node:http';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { mayPickFolder } from '../src/server/remoteAccess.js';

const J = { 'content-type': 'application/json' };
const PASS = 'correct horse battery staple';
const FILE_TOOLS = ['write_file', 'read_file', 'list_files'];

/** steps[i] = { name, args } to call a tool on request i; otherwise the model just answers "done". */
async function provider(t, steps = []) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, J); res.end(JSON.stringify({ data: [{ id: 'gpt-4o' }] })); return; }
      seen.push(JSON.parse(raw));
      const step = steps[seen.length - 1];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const frame = step
        ? { choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] } }] }
        : { choices: [{ delta: { content: 'done' } }] };
      res.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1` };
}

const toolNames = (body) => (body.tools ?? []).map((d) => d.function.name);

async function world(t, steps = [], options = {}) {
  const folderDir = await mkdtemp(join(tmpdir(), 'bunny-r4-'));
  const otherDir = await mkdtemp(join(tmpdir(), 'bunny-r4b-'));
  t.after(() => Promise.all([folderDir, otherDir].map((d) => rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))));
  const p = await provider(t, steps);
  const started = await startApp(t, { fake: false, lanAddress: '127.0.0.1', ...options });
  const connectBody = JSON.stringify({ apiKey: 'sk-test-000000000000', baseUrl: p.url });
  if (options.folderPickerOnly) await started.app.adminFetch('/api/providers/openai/connect', { method: 'POST', headers: J, body: connectBody });
  else await post(started.base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: p.url });
  return { ...started, folderDir, otherDir, seen: p.seen, locked: Boolean(options.folderPickerOnly) };
}

/** A device signed in over the LAN at `level`; returns device(method, path, body). */
async function makeDevice(t, w, level, { second = null } = {}) {
  const winFetch = (path, init) => (w.locked ? w.app.adminFetch(path, init) : fetch(`${w.base}${path}`, init)); // with the window lock on, the PC's own requests carry the admin secret
  const on = second ?? await (await winFetch('/api/remote', { method: 'PUT', headers: J, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  if (!second) t.after(() => w.app.remote.disable());
  const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
  const lan = (method, path, headers, body) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request({ host: u.hostname, port: u.port, path, method, headers: { ...(body ? J : {}), ...headers } }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers, json: () => { try { return JSON.parse(text); } catch { return null; } } })); });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  const signin = await lan('POST', '/api/remote/signin', { host, origin: `http://${host}` }, { passcode: PASS });
  const signed = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const page = await lan('GET', '/src/ui/index.html', { host, cookie: signed });
  const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec(page.text)[1];
  const devId = w.app.remote.list().at(-1).id; // the device just signed in
  assert.equal((await winFetch(`/api/remote/devices/${devId}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level }) })).status, 200);
  const setLevel = async (next) => { assert.equal((await winFetch(`/api/remote/devices/${devId}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level: next }) })).status, 200); };
  const device = (method, path, body) => lan(method, path, { host, cookie: signed, origin: `http://${host}`, 'x-bunny-csrf': csrf }, body);
  device.setLevel = setLevel; device.on = on;
  return device;
}

const windowPatch = (w, path, body) => fetch(`${w.base}${path}`, { method: 'PATCH', headers: J, body: JSON.stringify(body) });
const setFolder = (w, id, value) => windowPatch(w, `/api/sessions/${id}/setting/folder`, { value });
const winF = (w, path, init) => (w.locked ? w.app.adminFetch(path, init) : fetch(`${w.base}${path}`, init));
async function say(w, id, extra = {}) {
  const res = await winF(w, `/api/sessions/${id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', ...extra }) });
  if (process.env.R4DEBUG && res.status !== 200) console.log('say status', res.status, await res.clone().text());
  const events = []; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1];
      if (event && data) events.push({ event, data: JSON.parse(data) });
    }
  }
  return events;
}
const lastTools = (w) => toolNames(w.seen[w.seen.length - 1]);
const hasFileTools = (names) => FILE_TOOLS.some((n) => names.includes(n));
async function chat(w, create = {}) { return (await post(w.base, '/api/sessions', { title: 'r4', providerId: 'openai', model: 'gpt-4o', ...create })).body; }

test('1. every kind of stored chat: tools only with a folder and the window\'s mark, whatever the request says', async (t) => {
  const w = await world(t);
  const rows = [
    ['chat, no folder', async () => chat(w), false],
    ['picked in the window (folder + code)', async () => chat(w, { folder: w.folderDir }), true],
    ['code, no folder (an old record)', async () => { const s = await chat(w); await w.app.sessions.update(s.id, { workMode: 'code' }); return s; }, false],
    ['chat mode WITH a folder (an old record)', async () => { const s = await chat(w); await w.app.sessions.update(s.id, { folder: w.folderDir, workMode: 'chat' }); return s; }, false],
    ['a folder and no mark at all (an old record)', async () => { const s = await chat(w); await w.app.sessions.update(s.id, { folder: w.folderDir }); return s; }, false],
    ['stored delegate with a folder keeps its tools', async () => { const s = await chat(w); await w.app.sessions.update(s.id, { folder: w.folderDir, workMode: 'delegate' }); return s; }, true],
    ['stored cowork with a folder keeps its tools', async () => { const s = await chat(w); await w.app.sessions.update(s.id, { folder: w.folderDir, workMode: 'cowork' }); return s; }, true],
  ];
  for (const [name, make, tools] of rows) {
    const s = await make();
    await windowPatch(w, `/api/sessions/${s.id}/setting/permissionMode`, { value: 'ask' });
    for (const asked of [undefined, 'code']) {
      await say(w, s.id, asked ? { workMode: asked } : {});
      assert.equal(hasFileTools(lastTools(w)), tools, `${name} (request workMode ${asked}): file tools ${tools ? 'given' : 'not given'}`);
    }
  }
});

test('2. a held chat (folder, no mark) in Auto and in Smart gets no tool and runs no command', async (t) => {
  const w = await world(t, [{ name: 'run_command', args: { command: 'echo hi' } }]);
  for (const mode of ['auto', 'smart']) {
    const s = await chat(w);
    await w.app.sessions.update(s.id, { folder: w.folderDir, workMode: 'chat', permissionMode: mode });
    const events = await say(w, s.id);
    assert.equal(hasFileTools(lastTools(w)), false, mode);
    assert.equal(lastTools(w).includes('run_command'), false, mode);
    assert.ok(!events.some((e) => e.event === 'tool' && e.data.tool === 'run_command' && e.data.status !== 'denied'), `${mode}: no command ran`);
  }
});

test('3. window folder writes: add, the same again, replace, remove, through the three routes; update() callers couple nothing', async (t) => {
  const w = await world(t);
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  const s = await chat(w);
  assert.equal((await read(s.id)).workMode, 'chat');
  // route 1: setting/folder
  assert.equal((await setFolder(w, s.id, w.folderDir)).status, 200);
  assert.deepEqual([(await read(s.id)).folder, (await read(s.id)).workMode], [w.folderDir, 'code'], 'add');
  assert.equal((await setFolder(w, s.id, w.folderDir)).status, 200);
  assert.equal((await read(s.id)).workMode, 'code', 'the same one again counts');
  assert.equal((await setFolder(w, s.id, w.otherDir)).status, 200);
  assert.deepEqual([(await read(s.id)).folder, (await read(s.id)).workMode], [w.otherDir, 'code'], 'replace');
  assert.equal((await setFolder(w, s.id, '')).status, 200);
  assert.deepEqual([(await read(s.id)).folder ?? null, (await read(s.id)).workMode], [null, 'chat'], 'remove');
  // route 2: PATCH the session
  assert.equal((await windowPatch(w, `/api/sessions/${s.id}`, { folder: w.folderDir })).status, 200);
  assert.equal((await read(s.id)).workMode, 'code');
  assert.equal((await windowPatch(w, `/api/sessions/${s.id}`, { folder: '' })).status, 200);
  assert.equal((await read(s.id)).workMode, 'chat');
  // route 3: create
  const made = await chat(w, { folder: w.folderDir });
  assert.equal((await read(made.id)).workMode, 'code');
  assert.equal((await read((await chat(w)).id)).workMode, 'chat');
  // any other caller of update() writing a folder leaves the stored mode as it was
  const plain = await chat(w);
  await w.app.sessions.update(plain.id, { folder: w.folderDir });
  assert.equal((await read(plain.id)).workMode, 'chat', 'update() with a folder couples nothing');
});

test('4. a workMode sent by the window or by a device changes nothing', async (t) => {
  const w = await world(t);
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  const s = await chat(w, { folder: w.folderDir });
  const held = await chat(w); await w.app.sessions.update(held.id, { folder: w.folderDir, workMode: 'chat' });
  for (const via of ['setting', 'patch']) {
    const r = via === 'setting' ? await windowPatch(w, `/api/sessions/${held.id}/setting/workMode`, { value: 'code' }) : await windowPatch(w, `/api/sessions/${held.id}`, { workMode: 'code' });
    assert.equal(r.status, 200, `${via}: no error for an old page`);
    assert.equal((await read(held.id)).workMode, 'chat', `${via}: a held chat stays held`);
    const r2 = via === 'setting' ? await windowPatch(w, `/api/sessions/${s.id}/setting/workMode`, { value: 'chat' }) : await windowPatch(w, `/api/sessions/${s.id}`, { workMode: 'chat' });
    assert.equal(r2.status, 200);
    assert.equal((await read(s.id)).workMode, 'code', `${via}: a working chat is not switched off by it either`);
  }
  const made = await post(w.base, '/api/sessions', { title: 'x', workMode: 'code' });
  assert.equal(made.body.workMode, 'chat', 'create with workMode and no folder is a chat');
  for (const level of ['chats', 'everything']) {
    const device = await makeDevice(t, w, level);
    const r = await device('PATCH', `/api/sessions/${held.id}/setting/workMode`, { value: 'code' });
    assert.ok([200, 403].includes(r.status), `${level} device: ${r.status}`);
    assert.equal((await read(held.id)).workMode, 'chat', `${level} device cannot switch a held chat on`);
    w.app.remote.disable?.();
  }
});

test('5. body.workMode "chat" on a working chat: no tools this reply, tools on the next', async (t) => {
  const w = await world(t);
  const s = await chat(w, { folder: w.folderDir });
  await say(w, s.id, { workMode: 'chat' });
  assert.equal(hasFileTools(lastTools(w)), false);
  await say(w, s.id);
  assert.equal(hasFileTools(lastTools(w)), true);
});

test('6. a branch copy has what its parent had, never more', async (t) => {
  const w = await world(t);
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  const working = await chat(w, { folder: w.folderDir });
  const held = await chat(w); await w.app.sessions.update(held.id, { folder: w.folderDir, workMode: 'chat' });
  await w.app.sessions.append(working.id, { role: 'user', content: 'hi' }); await w.app.sessions.append(held.id, { role: 'user', content: 'hi' });
  const kidWorking = await post(w.base, `/api/sessions/${working.id}/fork`, {});
  const kidHeld = await post(w.base, `/api/sessions/${held.id}/fork`, {});
  assert.equal((await read(kidWorking.body.id)).workMode, 'code');
  assert.equal((await read(kidHeld.body.id)).workMode, 'chat');
  await say(w, kidHeld.body.id); assert.equal(hasFileTools(lastTools(w)), false);
});

test('8. a Chats device picks no folder for a chat, project or schedule; an Everything device picks none for a project or schedule; the one check says so', async (t) => {
  const w = await world(t);
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  const noFolder = await chat(w);
  const held = await chat(w); await w.app.sessions.update(held.id, { folder: w.otherDir, workMode: 'chat' });
  const project = (await post(w.base, '/api/projects', { name: 'p' })).body;
  const schedule = (await post(w.base, '/api/schedules', { name: 's', prompt: 'x', every: 'daily', time: '09:00' })).body;
  const refused = async (level, what, r) => { assert.equal(r.status, 403, `${level}: ${what}`); };
  for (const level of ['everything', 'chats']) {
    const device = await makeDevice(t, w, level);
    await refused(level, 'a project\'s folder', await device('PATCH', `/api/projects/${project.id}`, { folder: w.folderDir }));
    await refused(level, 'a new project with a folder', await device('POST', '/api/projects', { name: 'q', folder: w.folderDir }));
    if (schedule?.id) await refused(level, 'a schedule\'s folder', await device('PATCH', `/api/schedules/${schedule.id}`, { folder: w.folderDir }));
    if (level === 'chats') {
      await refused(level, 'set a no-folder chat\'s folder', await device('PATCH', `/api/sessions/${noFolder.id}/setting/folder`, { value: w.folderDir }));
      await refused(level, 'PATCH a chat\'s folder', await device('PATCH', `/api/sessions/${noFolder.id}`, { folder: w.folderDir }));
      await refused(level, 'remove a chat\'s folder', await device('PATCH', `/api/sessions/${held.id}`, { folder: '' }));
      await refused(level, 'create a chat in a folder', await device('POST', '/api/sessions', { title: 'd', folder: w.folderDir }));
    }
    w.app.remote.disable();
  }
  assert.equal((await read(noFolder.id)).folder ?? null, null);
  assert.equal((await read(held.id)).folder, w.otherDir);
  assert.equal((await read(noFolder.id)).workMode, 'chat');
  await say(w, held.id); assert.equal(hasFileTools(lastTools(w)), false, 'tools stay off');
  const everything = { bunnyDevice: true }; const window = {}; const chats = { bunnyRemote: true };
  assert.deepEqual(['chat', 'project', 'schedule'].map((k) => mayPickFolder(window, k)), [true, true, true]);
  assert.deepEqual(['chat', 'project', 'schedule'].map((k) => mayPickFolder(everything, k)), [true, false, false], 'the Everything level: a chat only');
  assert.deepEqual(['chat', 'project', 'schedule'].map((k) => mayPickFolder(chats, k)), [false, false, false], 'the Chats level: nothing');
});

test('8b. an Everything device picks a chat folder the PC window chose this launch: saved, stored code, tools in that folder only; nothing else changes', async (t) => {
  const w = await world(t, [], { folderPickerOnly: true });
  assert.equal(await w.app.chooseFolder(w.folderDir), true, 'the window chose this folder');
  const read = async (id) => w.app.sessions.get(id);
  const mk = async () => (await w.app.sessions.create({ title: 'phone', providerId: 'openai', model: 'gpt-4o', workMode: 'chat' }));
  const everything = await makeDevice(t, w, 'everything');
  // PATCH of a chat: a folder the window chose = saved with code; one nobody chose = 403 and nothing changes
  const a = await mk();
  const typed = await everything('PATCH', `/api/sessions/${a.id}/setting/folder`, { value: w.otherDir });
  assert.equal(typed.status, 403); assert.equal(typed.json().code, 'folder.notChosen');
  assert.deepEqual([(await read(a.id)).folder ?? null, (await read(a.id)).workMode], [null, 'chat']);
  const mode = (await read(a.id)).permissionMode;
  const ok = await everything('PATCH', `/api/sessions/${a.id}/setting/folder`, { value: w.folderDir });
  assert.equal(ok.status, 200, ok.text);
  const after = await read(a.id);
  assert.ok(after.folder); assert.equal(after.workMode, 'code'); assert.equal(after.permissionMode, mode, 'the permission mode did not loosen');
  await say(w, a.id); assert.equal(hasFileTools(lastTools(w)), true, 'tools work in the folder the window chose');
  // PATCH through the chat route, create with such a folder, and the same two results
  const b = await mk();
  assert.equal((await everything('PATCH', `/api/sessions/${b.id}`, { folder: w.otherDir })).status, 403);
  assert.equal((await everything('PATCH', `/api/sessions/${b.id}`, { folder: w.folderDir })).status, 200);
  assert.equal((await read(b.id)).workMode, 'code');
  assert.equal((await everything('POST', '/api/sessions', { title: 'x', folder: w.otherDir })).status, 403);
  const created = await everything('POST', '/api/sessions', { title: 'x', folder: w.folderDir });
  assert.equal(created.status, 200); assert.deepEqual([created.json().workMode, Boolean(created.json().folder)], ['code', true]);
  // removing it from the device is allowed at this level, and the chat then stores chat
  assert.equal((await everything('PATCH', `/api/sessions/${b.id}`, { folder: '' })).status, 200);
  assert.deepEqual([(await read(b.id)).folder ?? null, (await read(b.id)).workMode], [null, 'chat']);
  // a held chat (a folder that had no tools): the device's write turns tools on, as the person's own pick would
  const held = await mk(); await w.app.sessions.update(held.id, { folder: w.folderDir, workMode: 'chat' });
  await say(w, held.id); assert.equal(hasFileTools(lastTools(w)), false);
  assert.equal((await everything('PATCH', `/api/sessions/${held.id}/setting/folder`, { value: w.folderDir })).status, 200);
  assert.equal((await read(held.id)).workMode, 'code');
  // project and schedule folders from the same device stay with the window
  const project = (await w.app.adminFetch('/api/projects', { method: 'POST', headers: J, body: JSON.stringify({ name: 'p' }) }).then((r) => r.json()));
  assert.equal((await everything('PATCH', `/api/projects/${project.id}`, { folder: w.folderDir })).status, 403);
  assert.equal((await everything('POST', '/api/projects', { name: 'q', folder: w.folderDir })).status, 403);
  // lowered to Chats: the next pick is refused at once
  everything.setLevel && await everything.setLevel('chats');
  const c = await mk();
  const lowered = await everything('PATCH', `/api/sessions/${c.id}/setting/folder`, { value: w.folderDir });
  assert.equal(lowered.status, 403); assert.equal((await read(c.id)).folder ?? null, null);
  assert.equal((await everything('POST', '/api/sessions', { title: 'y', folder: w.folderDir })).status, 403);
  // signed out (device access off): nothing is saved
  w.app.remote.disable();
  const d = await mk();
  const off = await everything('PATCH', `/api/sessions/${d.id}/setting/folder`, { value: w.folderDir }).catch(() => ({ status: 0 }));
  assert.notEqual(off.status, 200); assert.equal((await read(d.id)).folder ?? null, null);
});

test('8c. the folder card from an Everything device: its yes counts only after ITS OWN folder write during the card, never copies files, and a Chats device cannot answer', async (t) => {
  const ask = { name: 'request_capability', args: { capability: 'code_mode', reason: 'to read' } };
  const scenarios = ['device-wrote-device-yes', 'window-wrote-device-yes', 'device-no-write-yes', 'chats-device-yes'];
  for (const scenario of scenarios) {
    const w = await world(t, [ask, { name: 'list_files', args: { path: '.' } }], { folderPickerOnly: true });
    await w.app.chooseFolder(w.folderDir);
    const s = await w.app.sessions.create({ title: 'phone card', providerId: 'openai', model: 'gpt-4o', workMode: 'chat', permissionMode: 'ask' });
    await w.app.artifacts.create({ sessionId: s.id, title: 'Note', kind: 'markdown', content: '# note' });
    const device = await makeDevice(t, w, scenario === 'chats-device-yes' ? 'chats' : 'everything');
    const res = await winF(w, `/api/sessions/${s.id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const tools = []; let card = null; let answerStatus = null;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const event = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1]; if (!event || !data) continue;
        const d = JSON.parse(data);
        if (event === 'tool') tools.push(d);
        if (event === 'capability') {
          card = d;
          const answerPath = `/api/sessions/${s.id}/capability/${d.id}`;
          if (scenario === 'device-wrote-device-yes') await device('PATCH', `/api/sessions/${s.id}/setting/folder`, { value: w.folderDir });
          if (scenario === 'window-wrote-device-yes') await w.app.adminFetch(`/api/sessions/${s.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: w.folderDir }) });
          const r = await device('POST', answerPath, { granted: true, copyFiles: true });
          answerStatus = r.status;
          if (scenario === 'chats-device-yes') await w.app.adminFetch(answerPath, { method: 'POST', headers: J, body: JSON.stringify({ granted: false }) }); // the window ends the card
        }
      }
    }
    assert.ok(card, `${scenario}: the card was shown`);
    assert.ok(card.copy && card.copy.count === 1, `${scenario}: the window-started card lists the made file`);
    const ran = tools.some((x) => x.tool === 'List .' && x.status !== 'denied');
    const entries = (await readdir(w.folderDir));
    assert.deepEqual(entries, [], `${scenario}: nothing was copied into the folder`);
    if (scenario === 'device-wrote-device-yes') assert.equal(ran, true, 'its own write + its yes: the reply goes on with file tools');
    else assert.equal(ran, false, `${scenario}: no grant`);
    if (scenario === 'chats-device-yes') assert.equal(answerStatus, 403);
  }
});

test('8d. in plain-browser dev mode too, a device saves only a folder the window chose: its own folder check does not choose one', async (t) => {
  const w = await world(t); // folderPickerOnly off
  const a = await chat(w);
  const device = await makeDevice(t, w, 'everything');
  assert.equal((await device('POST', '/api/folder/check', { folder: w.folderDir })).status, 200); // a device may ask, but asking chooses nothing
  assert.equal((await device('PATCH', `/api/sessions/${a.id}/setting/folder`, { value: w.folderDir })).status, 403);
  assert.equal((await post(w.base, '/api/folder/check', { folder: w.folderDir })).status, 200); // the window's check is the choosing
  assert.equal((await device('PATCH', `/api/sessions/${a.id}/setting/folder`, { value: w.folderDir })).status, 200);
  assert.equal((await w.app.sessions.get(a.id)).workMode, 'code');
});

test('8e. the card is answered by the same device that wrote the folder: device A writes and device B answers gives nothing; A writes and A answers does; the window answering a device-marked card gives nothing', async (t) => {
  const ask = { name: 'request_capability', args: { capability: 'code_mode', reason: 'to read' } };
  for (const scenario of ['A-writes-B-answers', 'A-writes-A-answers', 'A-writes-window-answers']) {
    const w = await world(t, [ask, { name: 'list_files', args: { path: '.' } }], { folderPickerOnly: true });
    await w.app.chooseFolder(w.folderDir);
    const s = await w.app.sessions.create({ title: 'two phones', providerId: 'openai', model: 'gpt-4o', workMode: 'chat', permissionMode: 'ask' });
    const A = await makeDevice(t, w, 'everything');
    const B = await makeDevice(t, w, 'everything', { second: A.on });
    const res = await winF(w, `/api/sessions/${s.id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const tools = [];
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const event = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1]; if (!event || !data) continue;
        const d = JSON.parse(data);
        if (event === 'tool') tools.push(d);
        if (event === 'capability') {
          const answerPath = `/api/sessions/${s.id}/capability/${d.id}`;
          assert.equal((await A('PATCH', `/api/sessions/${s.id}/setting/folder`, { value: w.folderDir })).status, 200);
          if (scenario === 'A-writes-A-answers') await A('POST', answerPath, { granted: true });
          else if (scenario === 'A-writes-B-answers') await B('POST', answerPath, { granted: true });
          else await w.app.adminFetch(answerPath, { method: 'POST', headers: J, body: JSON.stringify({ granted: true }) });
        }
      }
    }
    const ran = tools.some((x) => x.tool === 'List .' && x.status !== 'denied');
    assert.equal(ran, scenario === 'A-writes-A-answers', scenario);
  }
});

test('9. the folder card: a yes grants only from the window, with a folder the window wrote during this card', async (t) => {
  const askFolder = { name: 'request_capability', args: { capability: 'code_mode', reason: 'to edit the files' } };
  // a yes with no window folder write since the card gives nothing
  for (const scenario of ['no-write', 'device-yes', 'other-chat', 'second-yes', 'folder-removed', 'path-in-answer']) {
    const w = await world(t, [askFolder, { name: 'list_files', args: { path: '.' } }]);
    const s = await chat(w); const other = await chat(w);
    await windowPatch(w, `/api/sessions/${s.id}/setting/permissionMode`, { value: 'ask' });
    const device = scenario === 'device-yes' ? await makeDevice(t, w, 'everything') : null;
    const res = await fetch(`${w.base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const tools = []; let granted = null;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const event = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1]; if (!event || !data) continue;
        const d = JSON.parse(data);
        if (event === 'tool') tools.push(d);
        if (event === 'capability') {
          const answerPath = `/api/sessions/${s.id}/capability/${d.id}`;
          if (scenario === 'device-yes') { await setFolder(w, s.id, w.folderDir); await device('POST', answerPath, { granted: true }); }
          else if (scenario === 'other-chat') { await setFolder(w, s.id, w.folderDir); const r = await post(w.base, `/api/sessions/${other.id}/capability/${d.id}`, { granted: true }); assert.equal(r.status, 404); await post(w.base, answerPath, { granted: false }); }
          else if (scenario === 'second-yes') { await setFolder(w, s.id, w.folderDir); await post(w.base, answerPath, { granted: true }); const r2 = await post(w.base, answerPath, { granted: true }); assert.equal(r2.status, 404, 'a second answer gives nothing'); }
          else if (scenario === 'folder-removed') { await setFolder(w, s.id, w.folderDir); await setFolder(w, s.id, ''); await post(w.base, answerPath, { granted: true }); }
          else if (scenario === 'path-in-answer') { await post(w.base, answerPath, { granted: true, folder: w.folderDir, value: w.folderDir, workMode: 'code' }); }
          else { await post(w.base, answerPath, { granted: true }); } // no-write
          granted = scenario;
        }
      }
    }
    assert.equal(granted, scenario, 'the card was shown');
    const final = await (await fetch(`${w.base}/api/sessions/${s.id}`)).json();
    if (scenario === 'second-yes') continue; // the first yes was a proper one: see the next test
    assert.equal(tools.some((x) => x.tool === 'List .' && x.status !== 'denied'), false, `${scenario}: no tool ran`);
    if (['no-write', 'path-in-answer'].includes(scenario)) { assert.equal(final.workMode, 'chat', `${scenario}: nothing was written`); assert.equal(final.folder ?? null, null, `${scenario}: no folder came from the answer`); }
    if (scenario === 'folder-removed') assert.deepEqual([final.folder ?? null, final.workMode], [null, 'chat']);
  }
});

test('9b. the same card with the window\'s own pick, then a yes from the window: the reply goes on with file tools, same chat', async (t) => {
  const w = await world(t, [{ name: 'request_capability', args: { capability: 'code_mode', reason: 'to read the files' } }, { name: 'list_files', args: { path: '.' } }]);
  await writeFile(join(w.folderDir, 'a.txt'), 'x');
  const s = await chat(w); await windowPatch(w, `/api/sessions/${s.id}/setting/permissionMode`, { value: 'ask' });
  const res = await fetch(`${w.base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const tools = [];
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(frame)?.[1]; const data = /^data: (.*)$/m.exec(frame)?.[1]; if (!event || !data) continue;
      const d = JSON.parse(data);
      if (event === 'tool') tools.push(d);
      if (process.env.R4DEBUG) console.log(event, JSON.stringify(d).slice(0, 200));
      if (event === 'capability') { await setFolder(w, s.id, w.folderDir); await post(w.base, `/api/sessions/${s.id}/capability/${d.id}`, { granted: true }); }
    }
  }
  assert.ok(tools.some((x) => x.tool === 'List .'), 'the reply went on with file tools');
  assert.equal(lastTools(w).includes('list_files'), true);
});

test('15. the permission mode is the same before and after every folder write', async (t) => {
  const w = await world(t);
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  for (const mode of ['ask', 'auto', 'plan', 'accept', 'smart']) {
    const s = await chat(w); await windowPatch(w, `/api/sessions/${s.id}/setting/permissionMode`, { value: mode });
    for (const v of [w.folderDir, w.folderDir, w.otherDir, '']) { await setFolder(w, s.id, v); assert.equal((await read(s.id)).permissionMode, mode, `${mode} after folder "${v}"`); }
  }
});

test('16. a helper chat, incognito and a created chat keep what they had', async (t) => {
  const w = await world(t);
  const inc = await chat(w, { incognito: true });
  assert.equal(inc.workMode ?? 'chat', 'chat');
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  const noFolder = await chat(w);
  assert.equal((await read(noFolder.id)).workMode, 'chat');
});

test('13. changing or removing the folder of a chat with its own copy is refused; the same folder again is accepted', async (t) => {
  const w = await world(t);
  const s = await chat(w, { folder: w.folderDir });
  await w.app.sessions.setWorktree(s.id, { branch: 'bunny/x', path: join(w.otherDir, 'wt') });
  assert.equal((await setFolder(w, s.id, w.otherDir)).status, 409);
  assert.equal((await setFolder(w, s.id, '')).status, 409);
  assert.equal((await setFolder(w, s.id, w.folderDir)).status, 200);
});

test('11. /api/folder/check warns about a folder as wide as a drive or the home folder, and says nothing for an ordinary one', async (t) => {
  const w = await world(t);
  const ordinary = await (await post(w.base, '/api/folder/check', { folder: w.folderDir })).body;
  assert.equal(ordinary.wide, null);
  const home = (await post(w.base, '/api/folder/check', { folder: process.env.USERPROFILE ?? process.env.HOME })).body;
  assert.equal(home.code, 'folder.invalid'); // the home folder itself is refused now (workFolder.js)
  assert.match(home.message, /your whole user folder/);
});

test('who writes workMode: only the window\'s folder write, create, the schedule run, a helper and the demo route (a new caller fails here and goes to Security)', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const dir = new URL('../src/server/', import.meta.url);
  const found = [];
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), d);
      if (e.isDirectory()) { await walk(u); continue; }
      if (!e.name.endsWith('.js')) continue;
      const text = (await readFile(u, 'utf8')).replace(/\s+/g, ' ');
      for (const m of text.matchAll(/sessions\.(?:update|create)\((?:(?!sessions\.(?:update|create)\().){0,600}?workMode.{0,60}/g)) found.push(`${e.name}: ${m[0]}`);
    }
  };
  await walk(dir);
  const allowed = [/folder: next, workMode: next \? 'code' : 'chat'/, /workMode: schedule\.folder \? 'code' : 'chat'/, /workMode: workspace \? 'code' : 'chat'/, /folder, workMode: 'code', permissionMode: 'auto'/];
  const stray = found.filter((l) => !allowed.some((r) => r.test(l)));
  assert.deepEqual(stray, [], `a caller writes workMode that is not on the list:\n${stray.join('\n')}`);
  assert.ok(found.length >= 3, 'the known callers were found');
});

test('12. a held chat in Plan mode: leave_plan_mode gives no tool, and the command the model tries next does not run', async (t) => {
  const w = await world(t, [{ name: 'request_capability', args: { capability: 'leave_plan_mode', reason: 'to run it' } }, { name: 'run_command', args: { command: 'echo hi' } }]);
  const s = await chat(w);
  await w.app.sessions.update(s.id, { folder: w.folderDir, workMode: 'chat', permissionMode: 'plan' });
  const events = await say(w, s.id);
  assert.equal(events.some((e) => e.event === 'capability'), false, 'no card was asked: there is nothing to run commands in');
  assert.match(String(w.seen[1]?.messages?.filter((m) => m.role === 'tool').at(-1)?.content ?? ''), /No folder is chosen/);
  assert.ok(!events.some((e) => e.event === 'tool' && e.data.tool === 'run_command' && e.data.status !== 'denied'), 'no command ran');
  assert.equal((await w.app.sessions.get(s.id)).permissionMode, 'plan', 'still Plan');
});

test('F3: the commit routes are for Bunny\'s window only: a device of either level is refused, GET and POST, and the window is not', async (t) => {
  const w = await world(t, [], { folderPickerOnly: true });
  const a = await chat(w);
  const path = `/api/sessions/${a.id}/commit`;
  for (const level of ['chats', 'everything']) {
    const device = await makeDevice(t, w, level);
    assert.equal((await device('GET', path)).status, 403, `GET at ${level}`);
    assert.equal((await device('POST', path, { message: 'm', files: ['a.txt'], head: 'x' })).status, 403, `POST at ${level}`);
  }
  const win = await winF(w, path); // the chat has no folder: a plain answer, not a refusal for being a device
  assert.equal(win.status, 400);
});
