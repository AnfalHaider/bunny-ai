/**
 * RT3: out of credits on a hand-picked model. The next models come from OTHER providers first (the same account refuses its other pricey models too);
 * a "lower max_tokens" 402 gets one retry with less room on the same model before the model is given up on.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { startApp, post } from './helpers.js';
import { afterCreditsFailure, attemptsAfterCredits } from '../src/ui/credit-fallback.js';
import { smallerTokens, failureKind } from '../src/server/unavailable.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const NO_NUMBER = "The provider answered 402: This request's maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size";
const m = (providerId, id, extra = {}) => ({ providerId, id, ...extra });

test('RT3: after a credits failure the other providers come first, then a cheaper model of the same provider (free ones first)', () => {
  const failed = m('openrouter', 'gpt-5.1-codex-max');
  const queue = [m('openrouter', 'gpt-5.2-codex'), m('openrouter', 'small', { free: true }), m('nvidia', 'llama')];
  const next = afterCreditsFailure({ queue, tried: [failed], failed });
  assert.deepEqual(next.map((x) => `${x.providerId}/${x.id}`), ['nvidia/llama', 'openrouter/small', 'openrouter/gpt-5.2-codex']);
});

test('RT3: the run-3 case: the queue held only the same provider (two pricey models); the pool brings the other provider in, one model per provider first', () => {
  const failed = m('openrouter', 'gpt-5.1-codex-max');
  const queue = [m('openrouter', 'gpt-5.2-codex')];
  const pool = [failed, m('openrouter', 'gpt-5.2-codex'), m('nvidia', 'a'), m('nvidia', 'b'), m('groq', 'c'), m('nvidia', 'cooling', { coolingUntil: Date.now() + 60_000 }), m('mistral', 'gone', { unavailable: 'x' })];
  const next = afterCreditsFailure({ queue, pool, tried: [failed], failed });
  assert.deepEqual(next.map((x) => `${x.providerId}/${x.id}`), ['nvidia/a', 'groq/c', 'openrouter/gpt-5.2-codex'], 'one per provider, none resting or unavailable, the same provider last');
  assert.equal(afterCreditsFailure({ queue: [], pool: [], tried: [failed], failed }).length, 0, 'nothing else exists: nothing is invented');
});

test('RT3: Auto off, fallback on, a loaded catalogue with an nvidia model: after a 402 on the picked openrouter model the nvidia model is asked next, as the queue is built in chat.js', () => {
  // chat.js builds: the picked model, then the best two others for the job (here both on the same pricey provider)
  const picked = m('openrouter', 'openai/gpt-5.1-codex-max');
  const ranked = [m('openrouter', 'openai/gpt-5.2-codex'), m('openrouter', 'openai/gpt-5.1-codex'), m('nvidia', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', { free: true })];
  const queue = [picked, ...ranked.filter((x) => x.id !== picked.id).slice(0, 2)];
  assert.ok(!queue.some((q) => q.providerId === 'nvidia'), 'the two best others are both openrouter, so nvidia was never in the queue');
  const next = afterCreditsFailure({ queue: queue.slice(1), pool: ranked, tried: [picked], failed: picked });
  assert.equal(`${next[0].providerId}/${next[0].id}`, 'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'nvidia is asked next');
  assert.deepEqual(next.slice(1).map((x) => x.id), ['openai/gpt-5.2-codex', 'openai/gpt-5.1-codex'], 'the pricey ones only after it');
});

test('RT3: a model already asked is not asked again, and the same model on another provider still is', () => {
  const failed = m('openrouter', 'x');
  const next = afterCreditsFailure({ queue: [m('openrouter', 'x'), m('nvidia', 'x')], tried: [failed], failed });
  assert.deepEqual(next.map((n) => `${n.providerId}/${n.id}`), ['nvidia/x']);
});

test('RT3: a credits failure leaves room for two more tries, never past six', () => {
  assert.equal(attemptsAfterCredits(3, 1), 3);
  assert.equal(attemptsAfterCredits(3, 3), 5);
  assert.equal(attemptsAfterCredits(6, 5), 6);
});

test('RT3: "lower max_tokens" without a number asks for a smaller try; a number, or other words, do not', () => {
  assert.equal(smallerTokens(NO_NUMBER, 4096), 1024);
  assert.equal(smallerTokens(NO_NUMBER, 1000), 512, 'never under 512');
  assert.equal(smallerTokens(NO_NUMBER, 512), null, 'nothing smaller to ask for');
  assert.equal(smallerTokens('The provider answered 402: you requested up to 4096 tokens, but can only afford 1599', 4096), null, 'the provider gave a number: that path handles it');
  assert.equal(smallerTokens('The provider answered 402: Payment Required', 4096), null);
  assert.equal(smallerTokens('The provider answered 429: lower max_tokens', 4096), null, 'only a billing answer');
  assert.deepEqual(failureKind({ code: 'chat.http', message: NO_NUMBER }), { scope: 'model', reason: 'credits' });
});

async function provider(t, answer) {
  const bodies = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end(JSON.stringify({ data: [{ id: 'rich' }] })); return; }
      const body = JSON.parse(raw);
      bodies.push(body);
      answer(body, res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: s } = await post(base, '/api/sessions', { title: 'rt3', providerId: 'openai', model: 'rich' });
  return { base, id: s.id, bodies };
}
const say = async (base, id) => (await fetch(`${base}/api/sessions/${id}/messages`, {
  method: 'POST', headers: j, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: 'rich', workMode: 'chat' }),
})).text();
const pricey = (res) => { res.writeHead(402, j); res.end(`{"error":{"message":"This request's maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size"}}`); };

test('RT3: the 402 that says to lower max_tokens gets one retry on the same model with less room, and that answer is used', async (t) => {
  const { base, id, bodies } = await provider(t, (body, res) => {
    if (body.max_tokens > 2000) return pricey(res);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`${sse({ content: 'answered with less room' })}data: [DONE]\n\n`);
  });
  const stream = await say(base, id);
  assert.match(stream, /answered with less room/);
  assert.doesNotMatch(stream, /event: error/);
  assert.equal(bodies.length, 2, 'asked twice: once as set, once smaller');
  assert.ok(bodies[1].max_tokens < bodies[0].max_tokens && bodies[1].max_tokens >= 512, `${bodies[0].max_tokens} then ${bodies[1].max_tokens}`);
});

test('RT3: if the smaller try is refused too, the model is given up on after exactly two asks, with the credits reason', async (t) => {
  const { base, id, bodies } = await provider(t, (_body, res) => pricey(res));
  const stream = await say(base, id);
  const err = JSON.parse(/event: error\ndata: (.*)/.exec(stream)?.[1] ?? 'null');
  assert.equal(err?.reason, 'credits');
  assert.equal(err?.scope, 'model');
  assert.equal(bodies.length, 2, 'one retry, not a loop');
});
