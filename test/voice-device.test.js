import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { startApp } from './helpers.js';

// VOICE-INPUT (Security N2): a signed-in device at ANY level is refused the transcription route; the clip would be sent with the PC's provider key. Invented profile, a stand-in upstream that must never be called.
const PASS = 'correct horse battery staple'; const J = { 'content-type': 'application/json' };
const lan = (url, { method = 'GET', path = '/', headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const req = http.request({ host: u.hostname, port: u.port, path, method, headers: { ...(body ? J : {}), ...headers } }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers })); });
  req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
});

for (const level of ['chats', 'everything']) {
  test(`a ${level} device gets 403 on /api/voice/transcribe and nothing is sent to a provider`, async (t) => {
    let calls = 0;
    const started = await startApp(t, { lanAddress: '127.0.0.1', speechFetch: async () => { calls += 1; return new Response('{"text":"x"}'); } });
    await fetch(`${started.base}/api/providers/groq/connect`, { method: 'POST', headers: J, body: JSON.stringify({ apiKey: 'gsk_1234567890abcdef' }) });
    const on = await (await fetch(`${started.base}/api/remote`, { method: 'PUT', headers: J, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
    t.after(() => started.app.remote.disable());
    const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
    const signin = await lan(url, { method: 'POST', path: '/api/remote/signin', headers: { host, origin: `http://${host}` }, body: { passcode: PASS } });
    const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
    const page = await lan(url, { path: '/src/ui/index.html', headers: { host, cookie } });
    const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec(page.text)[1];
    if (level === 'everything') assert.equal((await fetch(`${started.base}/api/remote/devices/${started.app.remote.list()[0].id}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level: 'everything' }) })).status, 200);
    const r = await lan(url, { method: 'POST', path: '/api/voice/transcribe', headers: { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf }, body: { audio: Buffer.from('invented').toString('base64'), mime: 'audio/webm' } });
    assert.equal(r.status, 403);
    assert.equal(calls, 0);
  });
}
