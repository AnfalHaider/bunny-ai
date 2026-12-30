/** The request to the runner's own address: no give-up by itself, streams, aborts, and refuses every other address. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { localFetch } from '../src/server/localFetch.js';

const serve = async (handler) => { const srv = http.createServer(handler); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); return { srv, url: `http://127.0.0.1:${srv.address().port}/v1/chat/completions`, close: () => { srv.closeAllConnections?.(); srv.close(); } }; };

test('a silent runner that answers after a while gets its answer, in pieces, with its status and headers', async (t) => {
  const s = await serve((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { setTimeout(() => { res.writeHead(200, { 'content-type': 'text/event-stream', 'x-seen': b }); res.write('data: one\n\n'); setTimeout(() => res.end('data: two\n\n'), 50); }, 1500); }); });
  t.after(s.close);
  const t0 = Date.now();
  const res = await localFetch(s.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer k' }, body: '{"a":1}' });
  assert.ok(Date.now() - t0 >= 1400, 'it waited for the first bytes');
  assert.equal(res.status, 200); assert.equal(res.headers.get('x-seen'), '{"a":1}');
  assert.equal(await res.text(), 'data: one\n\ndata: two\n\n');
});

test('an error status keeps its status and body; Stop before the answer is an AbortError; Stop while reading ends the stream', async (t) => {
  const s = await serve((req, res) => { req.resume(); if (req.url.includes('bad')) { res.writeHead(500); res.end('boom'); return; } res.writeHead(200); res.write('start'); });
  t.after(s.close);
  const bad = await localFetch(s.url.replace('/v1', '/bad'), { method: 'POST', body: '{}' });
  assert.equal(bad.status, 500); assert.equal(await bad.text(), 'boom');
  const ctl = new AbortController(); const pending = localFetch(s.url, { method: 'POST', body: '{}', signal: ctl.signal });
  const res = await pending; ctl.abort();
  await assert.rejects(async () => { const r = res.body.getReader(); for (;;) { const { done } = await r.read(); if (done) throw new Error('ended quietly'); } }, (e) => e.name === 'AbortError' || /abort/i.test(e.message));
  const silent = await serve(() => {}); t.after(silent.close);
  const c2 = new AbortController(); const p2 = localFetch(silent.url, { method: 'POST', body: '{}', signal: c2.signal });
  setTimeout(() => c2.abort(), 100);
  await assert.rejects(p2, (e) => e.name === 'AbortError');
  await assert.rejects(localFetch(silent.url, { signal: AbortSignal.abort() }), (e) => e.name === 'AbortError');
});

test('only 127.0.0.1 over http is called: any other address is refused before anything is sent', async () => {
  for (const url of ['http://example.com/x', 'https://127.0.0.1/x', 'http://localhost:1/x', 'http://[::1]:1/x', 'http://127.0.0.2:1/x', 'file:///etc/passwd']) {
    await assert.rejects(localFetch(url, { method: 'POST', body: '{}' }), (e) => e instanceof TypeError || e.code === 'ERR_INVALID_URL', url);
  }
});

test('when the caller names the runner\'s port, any other port is refused before anything is sent', async (t) => {
  const s = await serve((req, res) => { req.resume(); res.end('ok'); });
  t.after(s.close);
  const port = new URL(s.url).port;
  assert.equal(await (await localFetch(s.url, { method: 'POST', body: '{}' }, { port })).text(), 'ok');
  await assert.rejects(localFetch(s.url, { method: 'POST', body: '{}' }, { port: Number(port) + 1 }), TypeError);
});
