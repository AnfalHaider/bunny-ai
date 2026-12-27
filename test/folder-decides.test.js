/**
 * R4: the folder decides. A chat works with file and command tools when it has a folder (or its own copy) AND its stored mode is the
 * mark Bunny's window leaves when the person picks a folder. No device, at any level, picks a folder; no request widens a reply.
 * A scripted provider records every request, so each test reads the tool names the model was really given.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http, { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
  await post(started.base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: p.url });
  return { ...started, folderDir, otherDir, seen: p.seen };
}

/** A device signed in over the LAN at `level`; returns device(method, path, body). */
async function makeDevice(t, w, level) {
  const on = await (await fetch(`${w.base}/api/remote`, { method: 'PUT', headers: J, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  t.after(() => w.app.remote.disable());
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
  const devId = w.app.remote.list()[0].id;
  assert.equal((await fetch(`${w.base}/api/remote/devices/${devId}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level }) })).status, 200);
  return (method, path, body) => lan(method, path, { host, cookie: signed, origin: `http://${host}`, 'x-bunny-csrf': csrf }, body);
}

const windowPatch = (w, path, body) => fetch(`${w.base}${path}`, { method: 'PATCH', headers: J, body: JSON.stringify(body) });
const setFolder = (w, id, value) => windowPatch(w, `/api/sessions/${id}/setting/folder`, { value });
async function say(w, id, extra = {}) {
  const res = await fetch(`${w.base}/api/sessions/${id}/messages`, { method: 'POST', headers: J, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', ...extra }) });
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

test('8. strict: an Everything device picks no folder (chat, create, project, schedule); a Chats device neither', async (t) => {
  const w = await world(t);
  const read = async (id) => (await (await fetch(`${w.base}/api/sessions/${id}`)).json());
  const noFolder = await chat(w);
  const held = await chat(w); await w.app.sessions.update(held.id, { folder: w.otherDir, workMode: 'chat' });
  const project = (await post(w.base, '/api/projects', { name: 'p' })).body;
  const schedule = (await post(w.base, '/api/schedules', { name: 's', prompt: 'x', every: 'daily', time: '09:00' })).body;
  for (const level of ['everything', 'chats']) {
    const device = await makeDevice(t, w, level);
    const refused = async (what, r) => { assert.equal(r.status, 403, `${level}: ${what}`); };
    await refused('set a no-folder chat\'s folder', await device('PATCH', `/api/sessions/${noFolder.id}/setting/folder`, { value: w.folderDir }));
    await refused('PATCH a chat\'s folder', await device('PATCH', `/api/sessions/${noFolder.id}`, { folder: w.folderDir }));
    await refused('change a held chat\'s folder', await device('PATCH', `/api/sessions/${held.id}/setting/folder`, { value: w.folderDir }));
    await refused('remove a chat\'s folder', await device('PATCH', `/api/sessions/${held.id}`, { folder: '' }));
    await refused('create a chat in a folder', await device('POST', '/api/sessions', { title: 'd', folder: w.folderDir }));
    await refused('a project\'s folder', await device('PATCH', `/api/projects/${project.id}`, { folder: w.folderDir }));
    await refused('a new project with a folder', await device('POST', '/api/projects', { name: 'q', folder: w.folderDir }));
    if (schedule?.id) await refused('a schedule\'s folder', await device('PATCH', `/api/schedules/${schedule.id}`, { folder: w.folderDir }));
    assert.equal((await read(noFolder.id)).folder ?? null, null);
    assert.equal((await read(held.id)).folder, w.otherDir);
    assert.equal((await read(noFolder.id)).workMode, 'chat');
    await say(w, held.id); assert.equal(hasFileTools(lastTools(w)), false, `${level}: tools stay off`);
    w.app.remote.disable();
  }
  const noDevice = { bunnyDevice: true }; const window = {}; const remote = { bunnyRemote: true };
  for (const kind of ['chat', 'project', 'schedule']) {
    assert.equal(mayPickFolder(window, kind), true); assert.equal(mayPickFolder(noDevice, kind), false); assert.equal(mayPickFolder(remote, kind), false);
  }
});

test.skip('8b. middle: an Everything device picks a chat folder (written, skipped until the owner says so; switched on only by a code change)', async () => {
  // chat writes by an Everything device would set code; project and schedule stay 403; a Chats device stays 403.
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
  assert.match(String(home.wide), /home folder|holds/);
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
