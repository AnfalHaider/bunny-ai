/** One question, one answer: a plain chat on a model on this PC is not sent back for a second reply (each one costs minutes there). Ollama stands for the model on this PC; a stand-in only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }] })}\n\n`;

async function asked(t, providerId, reply, question = 'how are you?') {
  const got = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(200, j); res.end(JSON.stringify({ data: [{ id: 'small' }, { id: 'openai/test-model-2' }] })); return; }
      got.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${sse({ content: reply })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  const { base } = await startApp(t, { fake: false });
  const connect = providerId === 'openai' ? { apiKey: 'sk-test-000000000000', baseUrl: url } : { baseUrl: url };
  assert.ok((await post(base, `/api/providers/${providerId}/connect`, connect)).status < 300);
  const model = providerId === 'openai' ? 'openai/test-model-2' : 'small';
  const id = (await post(base, '/api/sessions', { title: 'x', providerId, model })).body.id;
  await (await fetch(`${base}/api/sessions/${id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: question, providerId, model, permissionMode: 'auto' }) })).text();
  return got.filter((b) => b.messages.some((m) => m.role === 'user' && String(m.content).includes(question)));
}

const LINKY = 'I am well, thank you. More about me is at https://example.com/never-opened if you want it.';

test('a plain question to a model on this PC is asked once, even when the reply names a link it never opened', async (t) => {
  assert.equal((await asked(t, 'ollama', LINKY)).length, 1);
});

test('an online model is sent round once for such a link, as before', async (t) => {
  assert.equal((await asked(t, 'openai', LINKY)).length, 2);
});
