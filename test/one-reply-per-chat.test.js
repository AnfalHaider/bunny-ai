/** A chat answers one message at a time: a second send while a reply runs is refused, and the chat is free again however the reply ends. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const WORDS = 'Bunny is still answering in this chat.';

async function world(t) {
  const { base } = await startApp(t, { fake: false });
  const open = []; let mode = 'hold';
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      if (mode === 'error') { res.writeHead(500, j); res.end('{"error":{"message":"broken"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'part' } }] })}\n\n`);
      const finish = () => res.end('data: [DONE]\n\n');
      if (mode === 'quick') finish(); else open.push(finish);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: s } = await post(base, '/api/sessions', { title: 'one', providerId: 'openai', model: 'gpt-4o' });
  const send = (content = 'go', signal) => fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o' }), signal });
  const release = async () => { for (let i = 0; i < 100 && !open.length; i += 1) await new Promise((r) => setTimeout(r, 30)); open.splice(0).forEach((f) => f()); };
  const texts = async () => (await (await fetch(`${base}/api/sessions/${s.id}`)).json()).messages.filter((m) => m.role === 'user').map((m) => m.content);
  return { send, release, texts, set: (m) => { mode = m; } };
}

test('of two sends at once exactly one is answered, and the refused one leaves nothing in the chat', async (t) => {
  const w = await world(t);
  const both = await Promise.all([w.send('first'), w.send('second')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const refused = both.find((r) => r.status === 409);
  assert.equal((await refused.json()).message, WORDS);
  await w.release();
  await both.find((r) => r.status === 200).text();
  assert.equal((await w.texts()).length, 1);
});

test('the chat is free again after a reply ends, is stopped, or fails', async (t) => {
  const w = await world(t);
  w.set('quick');
  for (let i = 0; i < 3; i += 1) { const r = await w.send(); assert.equal(r.status, 200, `send ${i} straight after the last`); await r.text(); }
  w.set('hold');
  const ctl = new AbortController();
  const stopped = await w.send('stop me', ctl.signal);
  await stopped.body.getReader().read();
  ctl.abort();
  await new Promise((r) => setTimeout(r, 200));
  w.set('error');
  const failed = await w.send();
  assert.equal(failed.status, 200);
  await failed.text();
  w.set('quick');
  assert.equal((await w.send()).status, 200);
});
