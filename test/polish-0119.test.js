/**
 * v0.1.19 polish: a provider whose model list fails is named (not silently gone); a reply that stops at the smaller limit a low credit allowed is marked as a short answer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta, finish = null) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\n`;

async function scripted(t, onChat, { custom = false } = {}) {
  let modelsDown = false;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) {
        if (modelsDown) { res.writeHead(500, j); res.end('{"error":{"message":"upstream exploded"}}'); return; }
        res.writeHead(200, j); res.end(JSON.stringify({ data: [{ id: 'rich' }] })); return;
      }
      onChat(JSON.parse(raw), res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, discover: async () => { if (modelsDown) throw Object.assign(new Error('The provider answered 500'), { code: 'discovery.http' }); return [{ id: 'rich' }]; } });
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  if (custom) await post(base, '/api/providers/custom', { name: 'Scripted custom', baseUrl: url });
  else await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: url });
  return { base, down: (v) => { modelsDown = v; } };
}

test('POLISH S6: a provider whose model list cannot be read is named with the reason, and is gone from the list once it can be read again', async (t) => {
  const { base, down } = await scripted(t, () => {}, { custom: true });
  assert.deepEqual(await (await fetch(`${base}/api/models/problems`)).json(), [], 'nothing wrong at first');
  assert.ok((await (await fetch(`${base}/api/models`)).json()).length > 0);
  down(true);
  await fetch(`${base}/api/models?refresh=1`);
  const problems = await (await fetch(`${base}/api/models/problems`)).json();
  assert.equal(problems.length, 1);
  assert.match(problems[0].providerId, /^custom-/);
  assert.ok(problems[0].providerName && problems[0].message, 'it says which provider and why');
  assert.doesNotMatch(JSON.stringify(problems), /sk-test-0000/, 'no key in it');
  down(false);
  await fetch(`${base}/api/models?refresh=1`);
  assert.deepEqual(await (await fetch(`${base}/api/models/problems`)).json(), [], 'read again: no problem left');
});

test('POLISH: a reply that stops at the smaller limit a low credit allowed is saved as a short answer; an ordinary reply is not', async (t) => {
  const { base } = await scripted(t, (body, res) => {
    if (body.max_tokens > 2000) { res.writeHead(402, j); res.end(`{"error":{"message":"This request's maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size"}}`); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`${sse({ content: 'half an ans' })}${sse({}, 'length')}data: [DONE]\n\n`);
  });
  const { body: s } = await post(base, '/api/sessions', { title: 'short', providerId: 'openai', model: 'rich' });
  await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: 'rich', workMode: 'chat' }) })).text();
  const saved = (await (await fetch(`${base}/api/sessions/${s.id}`)).json()).messages.filter((m) => m.role === 'assistant' && m.kind !== 'error');
  assert.equal(saved.at(-1).content, 'half an ans');
  assert.ok(saved.at(-1).shortAnswer, 'marked as a short answer, with the provider name');
});

test('POLISH: a full-room reply that stops at the limit is not called a short answer (the credit was fine)', async (t) => {
  const { base } = await scripted(t, (body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`${sse({ content: 'long ans' })}${sse({}, 'length')}data: [DONE]\n\n`);
  });
  const { body: s } = await post(base, '/api/sessions', { title: 'long', providerId: 'openai', model: 'rich' });
  await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: 'rich', workMode: 'chat' }) })).text();
  const saved = (await (await fetch(`${base}/api/sessions/${s.id}`)).json()).messages.filter((m) => m.role === 'assistant');
  assert.equal(saved.at(-1).shortAnswer, undefined);
});
