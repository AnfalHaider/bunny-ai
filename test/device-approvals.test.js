/** From a paired device: replacing across files always asks, and a protected file is refused with no card. Invented folders, a scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const PASS = 'correct-horse-battery';
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;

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

async function world(t, calls) {
  const started = await startApp(t, { fake: false, lanAddress: '127.0.0.1' });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const n = body.messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(n < calls.length ? sse({ tool_calls: [{ index: 0, id: `c${n}`, function: { name: calls[n][0], arguments: JSON.stringify(calls[n][1]) } }] }) : sse({ content: 'done' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = started;
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-devapp-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'a.txt'), 'old\n');
  await writeFile(join(dir, '.env'), 'PORT=1\n');
  const { body: chat } = await post(base, '/api/sessions', { title: 'dev', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'ask' });

  const on = await (await fetch(`${base}/api/remote`, { method: 'PUT', headers: j, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  t.after(() => started.app.remote.disable());
  const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
  const signin = await lan(url, { method: 'POST', path: '/api/remote/signin', headers: { host, origin: `http://${host}` }, body: { passcode: PASS } });
  const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec((await lan(url, { path: '/src/ui/index.html', headers: { host, cookie } })).text)[1];
  await fetch(`${base}/api/remote/devices/${started.app.remote.list()[0].id}/level`, { method: 'PATCH', headers: j, body: JSON.stringify({ level: 'everything' }) });
  const w = { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf };
  const call = (method, path, body = null, onText = null) => lan(url, { method, path, headers: w, body, onText });

  /** The device switches the chat to Auto and sends; every card is answered from `by`. */
  async function run(answer) {
    const set = await call('PATCH', `/api/sessions/${chat.id}/setting/permissionMode`, { value: 'auto' });
    const cards = []; let seen = 0;
    const done = call('POST', `/api/sessions/${chat.id}/messages`, { content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }, (text) => {
      const all = [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
      for (const card of all.slice(seen)) { seen += 1; cards.push(card); answer(card, `/api/sessions/${chat.id}/permission/${card.id}`); }
    });
    const res = await done;
    assert.equal((await (await fetch(`${base}/api/sessions/${chat.id}`)).json()).permissionMode, 'auto', 'the device switched the chat to Auto');
    return { set, cards, res };
  }
  return { base, dir, chat, call, run, got: (n) => readFile(join(dir, n), 'utf8') };
}

test('from a device, replacing across files asks even in Auto', async (t) => {
  const w = await world(t, [['replace_in_files', { find: 'old', replace: 'new' }]]);
  const r = await w.run((card, path) => w.call('POST', path, { allowed: true }));
  assert.equal(r.cards.length, 1, `${r.set.status} ${r.res.status} ${r.res.text.slice(0, 600)}`);
  assert.equal(await w.got('a.txt'), 'new\n');
});

test('a protected file is refused to a device at once, with no card, and the reply goes on', { timeout: 30000 }, async (t) => {
  const w = await world(t, [['write_file', { path: '.env', content: 'PORT=2\n' }]]);
  const r = await w.run(() => {}); // nobody answers: a card would leave the reply waiting
  assert.equal(r.cards.length, 0);
  assert.match(r.res.text, /This file is protected\. Ask for this change in Bunny on your computer\./);
  assert.match(r.res.text, /event: done/);
  assert.equal(await w.got('.env'), 'PORT=1\n');
});
