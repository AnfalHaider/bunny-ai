// Changing or deleting an artifact is for Bunny's window and a device set to Everything. A device set to Chats may still create one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startApp, post, patch } from './helpers.js';
import { remotePolicy } from '../src/server/remoteAccess.js';

const PASS = 'correct horse battery staple'; const J = { 'content-type': 'application/json' };
function lan(url, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path, method, headers: { ...(body ? J : {}), ...headers } }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text, json: () => { try { return JSON.parse(text); } catch { return null; } }, headers: res.headers })); });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('the allow-list for a Chats device: create an artifact, not change or delete one', () => {
  const id = '00000000-0000-0000-0000-000000000000';
  assert.equal(remotePolicy('PATCH', `/api/artifacts/${id}`), false);
  assert.equal(remotePolicy('POST', '/api/artifacts'), true);
  assert.equal(remotePolicy('DELETE', `/api/artifacts/${id}`), false);
});

for (const [level, status] of [['chats', 403], ['everything', 200]]) {
  test(`a ${level} device renaming an artifact gets ${status}; the window may`, async (t) => {
    const started = await startApp(t, { lanAddress: '127.0.0.1' });
    const on = await (await fetch(`${started.base}/api/remote`, { method: 'PUT', headers: J, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
    t.after(() => started.app.remote.disable());
    const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
    const signin = await lan(url, { method: 'POST', path: '/api/remote/signin', headers: { host, origin: `http://${host}` }, body: { passcode: PASS } });
    const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
    const page = await lan(url, { path: '/src/ui/index.html', headers: { host, cookie } });
    const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec(page.text)[1];
    if (level === 'everything') assert.equal((await fetch(`${started.base}/api/remote/devices/${started.app.remote.list()[0].id}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level }) })).status, 200);
    const { body: made } = await post(started.base, '/api/artifacts', { title: 'Plan', type: 'markdown', content: '# Plan' });
    const id = (made.artifact ?? made).id;
    const answer = await lan(url, { method: 'PATCH', path: `/api/artifacts/${id}`, headers: { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf }, body: { givenName: 'From the device' } });
    assert.equal(answer.status, status, answer.text);
    if (status === 403) assert.deepEqual(answer.json(), { code: 'request.windowOnly', message: "Change this in Bunny's window." });
    assert.equal((await patch(started.base, `/api/artifacts/${id}`, { givenName: 'From the window' })).status, 200);
    const gone = await lan(url, { method: 'DELETE', path: `/api/artifacts/${id}`, headers: { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf } });
    assert.equal(gone.status, status, gone.text);
  });
}
