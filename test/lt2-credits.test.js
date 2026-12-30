/**
 * LT-2: a billing answer (HTTP 402, "exceeds your available credits", "insufficient credits") is a model-level failure with its own reason, "credits":
 * the page moves Auto on to the next model, the model rests for a while, and when nothing is left the note says what to do next.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { startApp, post } from './helpers.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failureKind, cooldownFor, outOfCredits, modelSpecificFailure, httpStatusOf } from '../src/server/unavailable.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const OPENROUTER = "The provider answered 402: This request's maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size.";

test('LT-2: the billing answers are recognised in the words the providers use, and ordinary failures are not', () => {
  for (const m of [OPENROUTER, 'The provider answered 402: Payment Required', 'Insufficient credits', 'insufficient balance on this key', 'You are out of credits', 'You have no credits left', 'You exceeded... Please add more credits', 'This request requires more credits']) assert.ok(outOfCredits(m), m);
  for (const m of ['The provider answered 429: Rate limit exceeded', 'The provider answered 500: upstream exploded', 'The provider answered 404: model not found', 'The model sent back an empty reply.']) assert.equal(outOfCredits(m), false, m);
  assert.deepEqual(failureKind({ code: 'chat.http', message: OPENROUTER }), { scope: 'model', reason: 'credits' });
  assert.equal(failureKind({ code: 'chat.http', message: 'The provider answered 429: Rate limit exceeded' }).reason, 'rate-limit', 'a rate limit stays a rate limit');
});

test('LT-2: a request too big for the credits rests that model for half an hour; credits gone altogether rest the provider for an hour', () => {
  assert.equal(cooldownFor(OPENROUTER), 30 * 60_000);
  assert.equal(cooldownFor('The provider answered 402: Insufficient credits'), 60 * 60_000);
  assert.equal(cooldownFor('The provider answered 429: Rate limit exceeded'), 2 * 60_000, 'unchanged');
});

async function app(t) {
  const hits = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end(JSON.stringify({ data: ['rich', 'cheap'].map((id) => ({ id })) })); return; }
      const body = JSON.parse(raw);
      hits.push(body.model);
      if (body.model === 'rich') { res.writeHead(402, j); res.end('{"error":{"message":"This request\'s maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size."}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${sse({ content: 'hello from cheap' })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: s } = await post(base, '/api/sessions', { title: 'lt2', providerId: 'openai', model: 'rich' });
  return { base, id: s.id, hits };
}
const say = async (base, id, model, extra = {}) => (await fetch(`${base}/api/sessions/${id}/messages`, {
  method: 'POST', headers: j, body: JSON.stringify({ content: 'hello', providerId: 'openai', model, workMode: 'chat', ...extra }),
})).text();
const errorEvent = (stream) => JSON.parse(/event: error\ndata: (.*)/.exec(stream)?.[1] ?? 'null');

test('LT-2: a 402 says it is the model that cannot pay (reason credits), rests that model, says what to do next; the next model then answers', async (t) => {
  const { base, id } = await app(t);
  const err = errorEvent(await say(base, id, 'rich', { auto: true, attemptsLeft: 1 }));
  assert.deepEqual([err.scope, err.reason, err.coolingScope], ['model', 'credits', 'model']);
  assert.ok(err.coolingUntil > Date.now() + 25 * 60_000, 'rests about half an hour');
  assert.match(err.message, /exceeds your available credits/);
  assert.match(err.message, /Add credits at that provider, or choose another model/);
  // the page then asks the next model (retry: true): it answers, and no "could not finish" note is left
  const ok = await say(base, id, 'cheap', { retry: true, auto: true, attemptsLeft: 0, fellBackFrom: 'rich', fellBackReason: 'credits', fellBackTries: 1 });
  assert.match(ok, /hello from cheap/);
  const messages = (await (await fetch(`${base}/api/sessions/${id}`)).json()).messages;
  assert.equal(messages.filter((m) => m.kind === 'error').length, 0);
  const answer = messages.findLast((m) => m.role === 'assistant');
  assert.deepEqual([answer.model, answer.fellBackFrom, answer.fellBackReason], ['cheap', 'rich', 'credits']);
});

test('LT-2: when no model is left the saved note carries the same next step', async (t) => {
  const { base, id } = await app(t);
  await say(base, id, 'rich', { auto: true, attemptsLeft: 0 });
  const note = (await (await fetch(`${base}/api/sessions/${id}`)).json()).messages.findLast((m) => m.kind === 'error');
  assert.match(note.content, /^rich could not finish: .*exceeds your available credits.*Add credits at that provider, or choose another model\.$/);
});

// ---- automations (schedules): the model of the schedule goes first, the next best take over, and the result says what happened ----
const promptSentTo = [];
async function scheduleApp(t, { broke = ['rich'], settings = null } = {}) {
  const hits = [];
  promptSentTo.length = 0;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end(JSON.stringify({ data: ['rich', 'cheap'].map((id) => ({ id })) })); return; }
      const body = JSON.parse(raw);
      hits.push(body.model);
      if (raw.includes('my private notes')) promptSentTo.push(body.model);
      if (broke.includes('*') || broke.includes(body.model)) { res.writeHead(402, j); res.end('{"error":{"message":"Insufficient credits"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${sse({ content: `report from ${body.model}` })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { app, base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  if (settings) await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify(settings) });
  await post(base, '/api/schedules', { name: 'nightly', prompt: 'report', everyMinutes: 1, providerId: 'openai', model: 'rich', permissionMode: 'plan' });
  return { app, base, hits };
}
const lastResult = async (base) => (await (await fetch(`${base}/api/schedules`)).json())[0].lastResult;

test('LT-2: a scheduled run whose model has no credits is carried on by the next model, and the result says so', async (t) => {
  const { app, base, hits } = await scheduleApp(t);
  const results = await app.runDueSchedules();
  assert.equal(results.length, 1);
  assert.equal(hits[0], 'rich');
  assert.notEqual(hits[1], 'rich', 'the next best model was asked');
  const text = await lastResult(base);
  assert.match(text, /report from /);
  assert.match(text, /Ran on .*; rich failed: credits/);
  assert.doesNotMatch(text, /^failed/);
  const row = (await (await fetch(`${base}/api/schedules`)).json())[0];
  assert.deepEqual([row.lastFailed, row.failures ?? 0], [false, 0], 'a replaced model is not a failed run (E4 counts only runs where every model failed)');
});

test('LT-2: when no model can answer, the result starts with "failed:" and keeps the provider\'s words', async (t) => {
  const { app, base } = await scheduleApp(t, { broke: ['*'] });
  await app.runDueSchedules();
  const text = await lastResult(base);
  assert.match(text, /^failed: .*Insufficient credits/);
  const row = (await (await fetch(`${base}/api/schedules`)).json())[0];
  assert.deepEqual([row.lastFailed, row.failures], [true, 1], 'every model failed: one failed run for E4 to count');
});

test('LT-2: with "when a model is busy" switched off, a scheduled run asks only its own model', async (t) => {
  const { app, base, hits } = await scheduleApp(t, { settings: { fallbackWhenBusy: false } });
  await app.runDueSchedules();
  assert.deepEqual([...new Set(hits)], ['rich']);
  assert.match(await lastResult(base), /^failed: /);
});

test('LT-2: a model that is resting (it just had no credits) is not asked again by the next scheduled run', async (t) => {
  const { app, base, hits } = await scheduleApp(t);
  await app.runDueSchedules();
  assert.equal(hits.filter((m) => m === 'rich').length, 1);
  await post(base, '/api/schedules', { name: 'second', prompt: 'report again', everyMinutes: 1, providerId: 'openai', model: 'rich', permissionMode: 'plan' });
  hits.length = 0;
  await app.runDueSchedules();
  assert.deepEqual(hits, [], 'it rests (and so does the rest of that provider), so nothing is asked');
  const second = (await (await fetch(`${base}/api/schedules`)).json()).find((x) => x.name === 'second');
  assert.match(second.lastResult, /^failed: every model that could do this is resting/);
});

test('LT-2: a key the provider rejects (401) rests that provider and the note says where to fix it', async (t) => {
  const server = createServer((req, res) => { req.resume(); req.on('end', () => { if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"m"}]}'); return; } res.writeHead(401, j); res.end('{"error":{"message":"bad key"}}'); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: s } = await post(base, '/api/sessions', { title: 'k', providerId: 'openai', model: 'm' });
  const err = errorEvent(await say(base, s.id, 'm', { auto: true, attemptsLeft: 0 }));
  assert.deepEqual([err.scope, err.reason, err.coolingScope], ['provider', 'key', 'provider']);
  assert.ok(err.coolingUntil > Date.now() + 5 * 60_000);
  assert.match(err.message, /rejected that key\. Open Settings, Providers/);
});

test('LT-2: the other answers that end or repeat a run: context too long, a removed model, a down model', () => {
  assert.deepEqual(failureKind({ code: 'chat.http', message: "The provider answered 400: This model's maximum context length is 8192 tokens. However, you requested 12000 tokens" }), { scope: 'model', reason: 'context' });
  assert.equal(cooldownFor("The provider answered 400: maximum context length is 8192 tokens"), 0, 'a long chat is no fault of the model');
  assert.equal(failureKind({ code: 'chat.http', message: 'The provider answered 500: upstream exploded' }).reason, 'unavailable');
  assert.equal(cooldownFor('The provider answered 500: upstream exploded'), 3 * 60_000);
  assert.equal(cooldownFor('The provider answered 503: Service Unavailable'), 3 * 60_000);
  assert.equal(cooldownFor('The provider answered 404: Not Found'), 10 * 60_000);
  assert.equal(cooldownFor('The provider answered 429: Rate limit exceeded'), 2 * 60_000, 'unchanged');
  assert.equal(cooldownFor('The model sent back an empty reply.'), 0);
  for (const m of ['The model `x` has been deprecated', 'This model has been retired', 'The model has been decommissioned']) assert.ok(modelSpecificFailure(m), m);
});

test('LT-2: a failed attempt does not become the chat\'s model; the model that answered does', async (t) => {
  const { base, id } = await app(t); // the chat was created for 'rich'; 'rich' answers 402, 'cheap' answers
  await say(base, id, 'cheap', { retry: false, attemptsLeft: 1 }); // an earlier answer by 'cheap'
  assert.equal((await (await fetch(`${base}/api/sessions/${id}`)).json()).model, 'cheap');
  await say(base, id, 'rich', { retry: true, attemptsLeft: 0 }); // 'rich' fails with 402
  assert.equal((await (await fetch(`${base}/api/sessions/${id}`)).json()).model, 'cheap', 'the model that failed was not written as the chat\'s model');
});

test('LT-2 (Security N2): the rest for a down model reads the provider\'s status, not digits in a model name', () => {
  const named = (status, model) => `The provider answered ${status}: model ${model} said something`;
  for (const model of ['llama-405b', 'qwen-500', 'model-503b', 'gpt-5.1-codex-max', 'x-408-y', 'v-404']) {
    assert.equal(cooldownFor(named(429, model)), 2 * 60_000, `${model}: still the 429 rest`);
    assert.equal(cooldownFor(`The provider answered 400: bad request for ${model}`), 0, `${model}: a 400 stays no rest`);
    assert.equal(cooldownFor(`${model} could not finish`), 0, `${model} alone is no status`);
  }
  assert.equal(httpStatusOf('The provider answered 502: Bad Gateway'), 502);
  assert.equal(httpStatusOf('Something answered 502'), 0);
  assert.equal(cooldownFor('The provider answered 502: Bad Gateway'), 3 * 60_000);
  assert.equal(cooldownFor('The provider answered 404: Not Found'), 10 * 60_000);
});

test('LT-2 (Security N1): saving or replacing a provider\'s key ends the rest the old key\'s rejection caused; a credits rest stays', async (t) => {
  const { createUnavailableStore } = await import('../src/server/unavailable.js');
  const store = createUnavailableStore({ file: join(await mkdtemp(join(tmpdir(), 'bunny-unav-')), 'u.json') });
  store.cool('openai', 10 * 60_000, null, 'key');
  store.cool('other', 60 * 60_000, null, 'credits');
  assert.ok(store.coolingUntil('openai') > Date.now());
  assert.equal(store.clearKeyRest('other'), false, 'a credits rest is not a key rest');
  assert.ok(store.coolingUntil('other') > Date.now());
  assert.equal(store.clearKeyRest('openai'), true);
  assert.equal(store.coolingUntil('openai'), 0);
  // through the app: a 401 rests the provider; connecting with a new key ends it
  const server = createServer((req, res) => { req.resume(); req.on('end', () => { if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"m"}]}'); return; } res.writeHead(401, j); res.end('{"error":{"message":"bad key"}}'); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl });
  const { body: s } = await post(base, '/api/sessions', { title: 'k', providerId: 'openai', model: 'm' });
  const first = errorEvent(await say(base, s.id, 'm', { auto: true, attemptsLeft: 0 }));
  const firstOpenai = async () => (await (await fetch(`${base}/api/models`)).json()).find((m) => m.providerId === 'openai');
  const listed0 = await firstOpenai();
  assert.ok(first.coolingUntil > Date.now() && listed0.coolingUntil > Date.now(), 'rested after the 401');
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-111111111111', baseUrl });
  assert.equal((await firstOpenai()).coolingUntil, null, 'the provider is no longer resting after the key was replaced');
});

test('LT-2 (Security, pre-existing): a provider error that holds a key is hidden before it is shown, saved in the chat note, or written into a task result', async (t) => {
  const leak = 'sk-abcdefghijklmnopqrstuvwxyz012345';
  const server = createServer((req, res) => { req.resume(); req.on('end', () => { if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"m"}]}'); return; } res.writeHead(400, j); res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${leak}. Visit https://x.test?api_key=abcdefgh12345678 to fix it.` } })); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { app, base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: s } = await post(base, '/api/sessions', { title: 'k', providerId: 'openai', model: 'm' });
  const stream = await say(base, s.id, 'm', { auto: true, attemptsLeft: 0 });
  const err = errorEvent(stream);
  assert.match(err.message, /Incorrect API key provided: \[hidden\]/, 'the sentence is kept');
  const everything = JSON.stringify(await (await fetch(`${base}/api/sessions/${s.id}`)).json()) + stream;
  assert.ok(!everything.includes(leak) && !everything.includes('abcdefgh12345678'), 'the key is nowhere in the stream or the saved chat');
  await post(base, '/api/schedules', { name: 'nightly', prompt: 'report', everyMinutes: 1, providerId: 'openai', model: 'm', permissionMode: 'plan' });
  await app.runDueSchedules();
  const row = (await (await fetch(`${base}/api/schedules`)).json())[0];
  assert.ok(!JSON.stringify(row).includes(leak) && !JSON.stringify(row).includes('abcdefgh12345678'), 'nor in the task result');
  assert.match(row.lastResult, /^failed: /);
  const { redactSecrets } = await import('../src/server/secretLike.js');
  assert.equal(redactSecrets('plain words, no secret'), 'plain words, no secret');
  assert.match(redactSecrets('x'.repeat(200_000)), /^x+…$/);
});

test('a scheduled run whose model is on this PC asks only that model, with "when a model is busy" on', async (t) => {
  const { app, base, hits } = await scheduleApp(t, { broke: ['*'] });
  const listed = await (await fetch(`${base}/api/providers`)).json();
  const openai = (listed.providers ?? listed).find((p) => p.id === 'openai');
  assert.ok(openai, 'an online provider is connected too');
  const made = await post(base, '/api/providers/ollama/connect', { baseUrl: openai.baseUrl });
  assert.ok(made.status < 300, JSON.stringify(made.body));
  const list = await (await fetch(`${base}/api/schedules`)).json();
  await fetch(`${base}/api/schedules/${list[0].id}`, { method: 'DELETE' });
  await post(base, '/api/schedules', { name: 'private', prompt: 'my private notes', everyMinutes: 1, providerId: 'ollama', model: 'cheap', permissionMode: 'plan' });
  await app.runDueSchedules();
  assert.deepEqual([...new Set(promptSentTo)], ['cheap'], 'no other model was sent the prompt');
  assert.match(await lastResult(base), /^failed: /);
});
