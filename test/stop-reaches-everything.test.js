import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post, json } from './helpers.js';
import { createTerminalStore } from '../src/server/terminal.js';

// W3 (guards spec 2026-12-09, S1 server part): Stop reaches everything a chat started: a background helper has its own abort, deleting a chat stops its helpers, and closing the server leaves no terminal.
const H = { 'content-type': 'application/json' };
const HELPER_TASK = 'SLOW-HELPER-TASK';
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 25)); } };

/** The parent starts one background helper; the helper's model never answers (it hangs) until the connection is closed. `gone` lists the helper requests whose connection ended. */
async function setup(t) {
  const state = { helperOpen: 0, helperGone: [], parentCalls: 0 };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, H); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw);
      const last = [...body.messages].reverse().find((m) => m.role === 'user');
      if (String(last?.content ?? '').includes(HELPER_TASK)) { // the helper: say nothing, keep the connection open
        state.helperOpen += 1;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.on('close', () => { state.helperGone.push(Date.now()); });
        return;
      }
      state.parentCalls += 1;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = state.parentCalls === 1
        ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'start_session', arguments: JSON.stringify({ title: 'slow', task: HELPER_TASK }) } }] }
        : { content: 'started' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base, app } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: parent } = await post(base, '/api/sessions', { title: 'parent' });
  await (await fetch(`${base}/api/sessions/${parent.id}/messages`, { method: 'POST', headers: H, body: JSON.stringify({ content: 'start a helper', providerId: 'openai', model: 'gpt-4o', workMode: 'chat' }) })).text();
  await until(() => state.helperOpen === 1);
  const child = (await (await fetch(`${base}/api/sessions`)).json()).find((s) => s.title === 'slow');
  assert.ok(child, 'the helper has its own chat');
  return { base, app, parent, child, state };
}

test('S1: a background helper stops within 1 s of its own chat\'s stop', async (t) => {
  const { base, child, state } = await setup(t);
  const at = Date.now();
  const r = await post(base, `/api/sessions/${child.id}/stop`, {});
  assert.equal(r.status, 200); assert.equal(r.body.stopped, true);
  await until(() => state.helperGone.length === 1, 1000);
  assert.ok(state.helperGone[0] - at < 1000);
  const done = await until(async () => { const c = (await json(base, `/api/sessions/${child.id}`)).body; return c.agentStatus === 'failed' || c.agentStatus === 'done' ? c : null; }, 3000);
  assert.ok(done, 'the helper chat is no longer "working"');
  assert.equal((await post(base, `/api/sessions/${child.id}/stop`, {})).body.stopped, false, 'a second stop finds nothing running');
});

test('S1: deleting the parent chat stops its background helper', async (t) => {
  const { base, parent, state } = await setup(t);
  const at = Date.now();
  const r = await fetch(`${base}/api/sessions/${parent.id}`, { method: 'DELETE' });
  assert.equal(r.status, 200);
  await until(() => state.helperGone.length === 1, 1000);
  assert.ok(state.helperGone[0] - at < 1000);
});

test('S1: a stop for a chat that does not exist is 404', async (t) => {
  const { base } = await startApp(t, { fake: false });
  assert.equal((await post(base, '/api/sessions/00000000-0000-0000-0000-000000000000/stop', {})).status, 404);
});

test('S1: stopAll ends every terminal (count the pids), and killOwned ends only a chat\'s own', async (t) => {
  const store = createTerminalStore();
  t.after(() => store.stopAll());
  const shell = process.platform === 'win32' ? 'cmd.exe' : 'sh';
  const mine = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  store.create({ shell, owner: mine }); store.create({ shell, owner: mine }); const c = store.create({ shell, owner: null });
  assert.equal(store.list().length, 3);
  assert.equal(store.killOwned(mine), 2);
  assert.deepEqual(store.list(), [c.id], 'the person\'s own terminal is untouched');
  const pids = store.stopAll();
  assert.equal(pids.length, 1);
  assert.equal(store.list().length, 0);
  await until(() => pids.every((p) => !alive(p)), 5000);
});

test('S1: closing the server leaves no terminal process', async (t) => {
  const { app, base } = await startApp(t, { fake: false });
  const shell = process.platform === 'win32' ? 'cmd.exe' : 'sh';
  assert.equal((await post(base, '/api/terminal/create', { shell })).status, 200);
  const pids = app.terminals.list().map((id) => app.terminals.read(id) && id);
  assert.equal(pids.length, 1, 'one terminal is open');
  await new Promise((r) => app.server.close(r));
  assert.equal(app.terminals.list().length, 0, 'no terminal is left after the server closed');
});
