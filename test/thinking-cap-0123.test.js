import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post, put } from './helpers.js';
import { modelThinkingBody, validCapValue, capKey } from '../src/providers/thinking.js';

// v0.1.23 A: a thinking cap for ONE documented host + model; nothing for any other provider, host or model.
const HOST = 'https://integrate.api.nvidia.com/v1';
const M = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';
const caps = (v) => ({ [`integrate.api.nvidia.com|${M}`]: v });

test('a number goes in the documented field reasoning_budget, only for the documented host and model; "off" is not offered', () => {
  assert.deepEqual(modelThinkingBody(HOST, M, caps(4096)), { reasoning_budget: 4096 });
  assert.deepEqual(modelThinkingBody(HOST, M, caps(0)), { reasoning_budget: 0 });
  assert.equal(modelThinkingBody(HOST, M, caps('off')), null, '"off" waits for a probe of the hosted endpoint');
  assert.equal(capKey(HOST, M), `integrate.api.nvidia.com|${M}`);
});

test('nothing is sent: no setting, another host, another model, another provider that only looks alike, or a value outside the documented range', () => {
  assert.equal(modelThinkingBody(HOST, M, undefined), null);
  assert.equal(modelThinkingBody(HOST, M, {}), null);
  assert.equal(modelThinkingBody(HOST, M, null), null);
  assert.equal(modelThinkingBody(HOST, M, []), null);
  // the same key, but another host
  for (const url of ['https://openrouter.ai/api/v1', 'https://api.openai.com/v1', 'http://127.0.0.1:1234/v1', 'https://integrate.api.nvidia.com.evil.example/v1', 'not a url', '', undefined]) {
    assert.equal(modelThinkingBody(url, M, { [`${String(url).replace(/^https?:\/\//, '').split('/')[0]}|${M}`]: 4096, [`integrate.api.nvidia.com|${M}`]: 4096 }), null, String(url));
  }
  // the documented host, another model
  for (const model of ['nvidia/llama-3.1-nemotron-70b-instruct', 'nvidia/nemotron-3-ultra-550b-a55b', 'gpt-4o-mini', '']) assert.equal(modelThinkingBody(HOST, model, { [`integrate.api.nvidia.com|${model}`]: 4096 }), null, model);
  for (const v of [-1, 32769, 1.5, '4096', 'on', true, NaN, null]) assert.equal(modelThinkingBody(HOST, M, caps(v)), null, String(v));
  assert.equal(validCapValue(32768), true); assert.equal(validCapValue(32769), false); assert.equal(validCapValue('off'), false);
});

test('the setting is saved only in its own form', async (t) => {
  const { base } = await startApp(t, { fake: true });
  const good = await put(base, '/api/settings', { thinkingCaps: caps(2048) });
  assert.equal(good.status, 200);
  for (const bad of [caps(-5), caps('maybe'), caps('off'), caps(40000), { 'no-bar': 100 }, [1], 'text', { 'a|b': 1, 'c|d': 2, 'e|f': 3, 'g|h': 4, 'i|j': 5, 'k|l': 6, 'm|n': 7, 'o|p': 8, 'q|r': 9, 's|t': 10, 'u|v': 11 }]) {
    const r = await put(base, '/api/settings', { thinkingCaps: bad });
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 60));
  }
});

test('through a real reply: a cap saved for the documented host is NOT sent to a provider on any other host', async (t) => {
  const seen = [];
  const provider = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(`{"data":[{"id":"${M}"}]}`); return; }
      seen.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'plain' } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { provider.closeAllConnections?.(); provider.close(r); }));
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${provider.address().port}/v1` });
  await put(base, '/api/settings', { thinkingCaps: { ...caps(1024), [`127.0.0.1|${M}`]: 1024 } });
  const { body: session } = await post(base, '/api/sessions', { title: 'cap' });
  await (await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: M }) })).text();
  assert.ok(seen.length >= 1);
  assert.ok(!('reasoning_budget' in seen.at(-1)) && !('chat_template_kwargs' in seen.at(-1)), 'a local address is not the documented host');
});
