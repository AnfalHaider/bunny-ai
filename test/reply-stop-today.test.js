/** What happens today when a reply's connection closes. These pass before replies are held apart from the request, and must still pass after. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const chunk = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const call = (name, args) => `${chunk({ tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) } }] })}data: [DONE]\n\n`;

/** `act(res, body)` answers each model request. */
async function world(t, act, appOpts = {}) {
  const started = await startApp(t, { fake: false, ...appOpts });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {};
      if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      act(res, body);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(started.base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${started.base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-stop-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const { body: s } = await post(started.base, '/api/sessions', { title: 'stop', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'ask' });
  const message = { content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' };
  const chat = async () => (await (await fetch(`${started.base}/api/sessions/${s.id}`)).json());
  const status = async () => { const list = await (await fetch(`${started.base}/api/sessions`)).json(); const all = Array.isArray(list) ? list : Object.values(list).find(Array.isArray); assert.ok(all, JSON.stringify(list).slice(0, 300)); return all.find((x) => x.id === s.id)?.replyStatus ?? null; };
  /** Sends, reads until `seen` shows, then closes the connection as the window's Stop does. */
  const sendThenClose = async (seen, extra = {}) => {
    const ctl = new AbortController();
    const res = await fetch(`${started.base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ ...message, ...extra }), signal: ctl.signal });
    const reader = res.body.getReader(); let text = '';
    while (!seen.test(text)) { const { done, value } = await reader.read(); assert.ok(!done, `ended before ${seen}: ${text}`); text += new TextDecoder().decode(value); }
    assert.notEqual(await status(), null, 'the chat shows as busy while the reply runs');
    ctl.abort();
    return text;
  };
  return { ...started, s, dir, message, chat, status, sendThenClose };
}
const until = async (what, check) => { for (let i = 0; i < 100; i += 1) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`never: ${what}`); };
/** Holds the answer open and says when the server gave up on it. */
const held = (state) => (res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(chunk({ content: 'half an answer' })); res.on('close', () => { state.dropped = true; }); };
const exists = (p) => stat(p).then(() => true, () => false);

for (const [who, extra] of [['the window', {}], ['a scheduled run', { scheduledTask: 'invented task' }]]) {
  test(`${who} closing mid-words saves what arrived, stops the model call and frees the chat`, async (t) => {
    const state = {};
    const w = await world(t, held(state));
    await w.sendThenClose(/half an answer/, extra);
    await until('the model call is dropped', () => state.dropped);
    await until('the partial is saved', async () => (await w.chat()).messages.some((m) => m.kind === 'partial' && m.content.includes('half an answer')));
    assert.equal(await w.status(), null);
  });
}

test('closing while a permission card waits runs nothing and frees the chat', async (t) => {
  let asked = 0;
  const w = await world(t, (res) => { asked += 1; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(call('write_file', { path: 'new.txt', content: 'x' })); });
  await w.sendThenClose(/event: permission/);
  await until('the chat is free', async () => (await w.status()) === null);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await exists(join(w.dir, 'new.txt')), false);
  assert.equal(asked, 1);
});

test('closing while a question card waits ends it unanswered', async (t) => {
  let asked = 0;
  const w = await world(t, (res) => { asked += 1; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(call('ask_user', { question: 'Which?', choices: [{ label: 'A', reason: 'x', recommended: true }, { label: 'B', reason: 'y' }] })); });
  const text = await w.sendThenClose(/event: question\ndata: .*\n/);
  const id = JSON.parse(/event: question\ndata: (.*)\n/.exec(text)[1]).id;
  await until('the chat is free', async () => (await w.status()) === null);
  const late = await fetch(`${w.base}/api/sessions/${w.s.id}/question/${id}`, { method: 'POST', headers: j, body: JSON.stringify({ choices: ['A'] }) });
  assert.equal(late.status, 404);
  assert.equal(asked, 1);
});

test('a model service error mid-reply ends the reply as failed', async (t) => {
  const w = await world(t, (res) => { res.writeHead(500, j); res.end('{"error":{"message":"broken"}}'); });
  const res = await fetch(`${w.base}/api/sessions/${w.s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify(w.message) });
  assert.match(await res.text(), /event: error/);
  assert.equal(await w.status(), 'failed');
});

test('a phone closing its connection ends its reply', async (t) => {
  const state = {};
  const PASS = 'a-long-test-passcode-1';
  const w = await world(t, held(state), { lanAddress: '127.0.0.1' });
  const on = await (await fetch(`${w.base}/api/remote`, { method: 'PUT', headers: j, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  t.after(() => w.app.remote.disable());
  const url = new URL(on.url);
  const lan = (path, { method = 'GET', headers = {}, body = null, onData = null } = {}) => new Promise((resolve, reject) => {
    const req = request({ hostname: url.hostname, port: url.port, method, path, headers: { host: url.host, origin: url.origin, ...headers, ...(body ? j : {}) } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; onData?.(text, req, resolve); });
      res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    req.on('error', (err) => (req.destroyed ? null : reject(err)));
    req.end(body ? JSON.stringify(body) : undefined);
  });
  const signin = await lan('/api/remote/signin', { method: 'POST', body: { passcode: PASS } });
  const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec((await lan('/src/ui/index.html', { headers: { cookie } })).text)[1];
  await fetch(`${w.base}/api/remote/devices/${w.app.remote.list()[0].id}/level`, { method: 'PATCH', headers: j, body: JSON.stringify({ level: 'everything' }) });
  const sent = await lan(`/api/sessions/${w.s.id}/messages`, { method: 'POST', headers: { cookie, 'x-bunny-csrf': csrf }, body: w.message, onData: (text, req, resolve) => { if (/half an answer/.test(text)) { resolve({ seen: true }); req.destroy(); } } });
  assert.equal(sent.seen, true, JSON.stringify(sent));
  await until('the model call is dropped', () => state.dropped);
  await until('the partial is saved', async () => (await w.chat()).messages.some((m) => m.kind === 'partial'));
  assert.equal(await w.status(), null);
});
