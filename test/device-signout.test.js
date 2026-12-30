/** Signing a device out ends its Auto from the next step of a running reply. Invented folder, scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const PASS = 'correct-horse-battery';
const clear = { recursive: true, force: true, maxRetries: 20, retryDelay: 200 };

function lan(base, { method = 'GET', path = '/', headers = {}, body = null, onText = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    const req = request({ host: u.hostname, port: u.port, method, path, headers: { ...headers, ...(body ? j : {}) } }, (res) => {
      let text = ''; res.on('data', (c) => { text += c; onText?.(text); }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

/** `script(toolsSoFar)` gives the next tool call or a string; `between` runs before the second model turn. */
async function world(t, script, between = async () => {}) {
  const started = await startApp(t, { fake: false, lanAddress: '127.0.0.1' });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-signout-')); t.after(() => rm(dir, clear));
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const n = body.messages.filter((m) => m.role === 'tool').length;
      if (n === 1) await between();
      const next = script(n);
      const delta = typeof next === 'string' ? { content: next } : { tool_calls: [{ index: 0, id: `c${n}`, function: { name: next[0], arguments: JSON.stringify(next[1]) } }] };
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = started;
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: chat } = await post(base, '/api/sessions', { title: 'x', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'ask' });
  const path = `/api/sessions/${chat.id}`;
  const msg = { content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' };

  async function device() {
    const on = await (await fetch(`${base}/api/remote`, { method: 'PUT', headers: j, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
    t.after(() => started.app.remote.disable());
    const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
    const signin = await lan(url, { method: 'POST', path: '/api/remote/signin', headers: { host, origin: `http://${host}` }, body: { passcode: PASS } });
    const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
    const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec((await lan(url, { path: '/src/ui/index.html', headers: { host, cookie } })).text)[1];
    const id = started.app.remote.list()[0].id;
    await fetch(`${base}/api/remote/devices/${id}/level`, { method: 'PATCH', headers: j, body: JSON.stringify({ level: 'everything' }) });
    const headers = { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf };
    return { id, call: (method, p, body = null, onText = null) => lan(url, { method, path: p, headers, body, onText }), signOut: () => started.app.remote.signOutDevice(id) };
  }
  const messages = async () => (await (await fetch(`${base}${path}`)).json()).messages;
  return { base, dir, path, msg, device, messages };
}
const write = (name) => ['write_file', { path: name, content: 'x\n' }];
const two = (n) => (n === 0 ? write('a.txt') : n === 1 ? write('b.txt') : 'done');

/** Reads a reply sent from the window, answering every card with `allowed`. */
async function read(w, cards, allowed = false) {
  const res = await fetch(`${w.base}${w.path}/messages`, { method: 'POST', headers: j, body: JSON.stringify(w.msg) });
  const reader = res.body.getReader(); const decoder = new TextDecoder(); let text = ''; let seen = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; text += decoder.decode(value, { stream: true });
    const all = [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
    for (const card of all.slice(seen)) { seen += 1; cards.push(card); await post(w.base, `${w.path}/permission/${card.id}`, { allowed }); }
  }
  return text;
}

test('a device signed out mid-reply: its next step is not done, and the reply does not wait', { timeout: 30000 }, async (t) => {
  let d;
  const w = await world(t, two, async () => { d.signOut(); });
  d = await w.device();
  await d.call('PATCH', `${w.path}/setting/permissionMode`, { value: 'auto' });
  const res = await d.call('POST', `${w.path}/messages`, w.msg);
  assert.equal(existsSync(join(w.dir, 'a.txt')), true, 'Auto while signed in');
  assert.equal(existsSync(join(w.dir, 'b.txt')), false, res.text.slice(-800));
  assert.match(res.text, /event: done/);
});

test("a chat a device put on Auto asks in the window once that device is signed out", { timeout: 30000 }, async (t) => {
  let d; const cards = [];
  const w = await world(t, two, async () => { d.signOut(); });
  d = await w.device();
  await d.call('PATCH', `${w.path}/setting/permissionMode`, { value: 'auto' });
  await read(w, cards);
  assert.equal(cards.length, 1);
  assert.equal(existsSync(join(w.dir, 'a.txt')), true);
  assert.equal(existsSync(join(w.dir, 'b.txt')), false);
});

test('after the device is signed out, the next reply from the window asks: the chat is no longer on Auto', { timeout: 30000 }, async (t) => {
  const cards = [];
  const w = await world(t, (n) => (n === 0 ? write('c.txt') : 'done'));
  const d = await w.device();
  await d.call('PATCH', `${w.path}/setting/permissionMode`, { value: 'auto' });
  d.signOut();
  const chat = async () => (await (await fetch(`${w.base}${w.path}`)).json());
  for (let i = 0; i < 50 && (await chat()).permissionMode === 'auto'; i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.equal((await chat()).permissionMode, 'ask');
  await read(w, cards);
  assert.equal(cards.length, 1);
  assert.equal(existsSync(join(w.dir, 'c.txt')), false);
});
