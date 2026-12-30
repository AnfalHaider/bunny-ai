/** The person's word on a step that may not have finished: only from Bunny's own window, only for that step of that chat. Invented data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { createSessionStore } from '../src/server/sessions.js';
import { stepSig } from '../src/server/finishedSteps.js';

const j = { 'content-type': 'application/json' };
const PASS = 'correct-horse-battery';
const sig = stepSig('run_command', { command: 'node send.js' });

function lan(base, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    const req = request({ host: u.hostname, port: u.port, method, path, headers: { ...headers, ...(body ? j : {}) } }, (res) => {
      let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('a device cannot answer for a step; the window can, once, and only for that step of that chat', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-answer-')); t.after(() => rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const store = createSessionStore({ dir: join(dataDir, 'sessions') });
  const { id } = await store.create({ title: 'x' });
  const user = (await store.append(id, { role: 'user', content: 'send it' })).messages.at(-1);
  const step = (await store.append(id, { role: 'assistant', kind: 'tool_call', tool: 'Run node send.js', status: 'failed', content: '', unfinished: 'Run node send.js', sig, command: true })).messages.at(-1);
  const other = (await store.create({ title: 'y' })).id;

  const started = await startApp(t, { dataDir, lanAddress: '127.0.0.1' });
  const { base } = started;
  const at = (chat, message) => `/api/sessions/${chat}/steps/${message}`;
  const kept = async () => (await (await fetch(`${base}/api/sessions/${id}`)).json()).messages.find((m) => m.id === step.id);

  const on = await (await fetch(`${base}/api/remote`, { method: 'PUT', headers: j, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  t.after(() => started.app.remote.disable());
  const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
  const signin = await lan(url, { method: 'POST', path: '/api/remote/signin', headers: { host, origin: `http://${host}` }, body: { passcode: PASS } });
  const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec((await lan(url, { path: '/src/ui/index.html', headers: { host, cookie } })).text)[1];
  const headers = { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf };
  const device = started.app.remote.list()[0].id;

  for (const level of [null, 'everything']) {
    if (level) await fetch(`${base}/api/remote/devices/${device}/level`, { method: 'PATCH', headers: j, body: JSON.stringify({ level }) });
    for (const answer of ['done', 'again']) {
      const res = await lan(url, { method: 'POST', path: at(id, step.id), headers, body: { answer } });
      assert.equal(res.status, 403, `${level ?? 'limited'} device, ${answer}: ${res.text}`);
    }
  }
  assert.equal((await kept()).answered, undefined);
  assert.equal((await post(base, at(other, step.id), { answer: 'done' })).status, 404, "another chat's step");
  assert.equal((await post(base, at(id, user.id), { answer: 'again' })).status, 404, 'an ordinary message');
  assert.equal((await post(base, at(id, step.id), { answer: 'yes' })).status, 400);
  assert.equal((await post(base, at(id, step.id), { answer: 'done' })).status, 200);
  assert.equal((await post(base, at(id, step.id), { answer: 'again' })).status, 404, 'answered once');
  const now = await kept();
  assert.deepEqual([now.answered, now.sig], ['done', sig]);
});
