/**
 * v0.1.17 resilience (Tech Lead's review, A1, A2, A4):
 * A1 a model round that fails with 429, 5xx, a stall or an unreachable address after the first step is asked again (up to 3 times, Retry-After honoured, Stop respected);
 * A2 the conversation is kept within the model's own window; A4 the open-steps nudge also runs in a chat with no folder.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { streamChat, contextCharsFor, retryAfterMs, retryable, RETRY_WAITS } from '../src/server/chat.js';

const sse = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\n`;
const j = { 'content-type': 'application/json' };
const TOOL = [{ type: 'function', function: { name: 'look', description: 'look', parameters: { type: 'object', properties: {} } } }];
const noWait = async () => {}; // the tests do not sleep

/** A provider with a script: each entry answers one request: a status number, 'ok', or { tool: true }, { status, retryAfter }. */
async function provider(t, script) {
  const seen = []; let n = 0;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"m"}]}'); return; }
      const body = JSON.parse(raw); seen.push(body);
      const step = script[Math.min(n, script.length - 1)]; n += 1;
      if (typeof step === 'number' || step?.status) {
        const status = typeof step === 'number' ? step : step.status;
        res.writeHead(status, { ...j, ...(step.retryAfter !== undefined ? { 'retry-after': String(step.retryAfter) } : {}) });
        res.end(`{"error":{"message":"busy ${status}"}}`); return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (step?.tool) res.end(sse({ tool_calls: [{ index: 0, id: `c${n}`, function: { name: 'look', arguments: '{}' } }] }) + 'data: [DONE]\n\n');
      else res.end(sse({ content: step?.text ?? 'all done' }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { seen, baseUrl: `http://127.0.0.1:${server.address().port}/v1` };
}
async function run(opts) { let out = ''; for await (const d of streamChat({ model: 'm', messages: [{ role: 'user', content: 'go' }], tools: TOOL, runTool: async () => 'seen', sleep: noWait, ...opts })) out += d; return out; }

test('A1: after the first step, a round that gets 429, then 500, then answers is asked again and the job goes on', async (t) => {
  const p = await provider(t, [{ tool: true }, 429, 500, { text: 'finished' }]);
  const notices = [];
  const out = await run({ baseUrl: p.baseUrl, onRetry: (x) => notices.push(x) });
  assert.equal(out, 'finished');
  assert.equal(p.seen.length, 4, 'one step, two failed asks, one that answered');
  assert.deepEqual(notices.map((n) => [n.attempt, n.of, n.status]), [[1, 3, 429], [2, 3, 500]], 'the person is told each time');
});

test('A1: a provider that always fails is asked 3 more times, then the error is raised; the first round is asked again too (v0.1.20 F)', async (t) => {
  const p = await provider(t, [{ tool: true }, 503]);
  await assert.rejects(run({ baseUrl: p.baseUrl }), /answered 503/);
  assert.equal(p.seen.length, 1 + 1 + 3, 'the step, the failed round, and 3 retries');
  const q = await provider(t, [503]);
  await assert.rejects(run({ baseUrl: q.baseUrl, onRetry: () => {} }), /answered 503/);
  assert.equal(q.seen.length, 1 + 3, 'v0.1.20 F: the first round is asked 3 more times too before the caller moves to the next model');
});

test('A1: errors that will not change are not retried: 401, 400 and a missing model', async (t) => {
  for (const status of [401, 400, 404]) {
    const p = await provider(t, [{ tool: true }, status]);
    await assert.rejects(run({ baseUrl: p.baseUrl }));
    assert.equal(p.seen.length, 2, `${status}: asked once after the step, no retry`);
  }
  assert.equal(retryable({ code: 'chat.http', status: 404 }), false);
  assert.equal(retryable({ code: 'chat.stalled' }), true);
  assert.equal(retryable({ code: 'chat.unreachable' }), true);
});

test('A1: Retry-After is honoured (and read as seconds or a date); one that asks for more than a minute is not waited for', async (t) => {
  assert.equal(retryAfterMs('7'), 7000);
  assert.equal(retryAfterMs(new Date(Date.now() + 20_000).toUTCString()) > 15_000, true);
  assert.equal(retryAfterMs(null), 0);
  const waits = [];
  const p = await provider(t, [{ tool: true }, { status: 429, retryAfter: 12 }, { text: 'ok' }]);
  await run({ baseUrl: p.baseUrl, sleep: async (ms) => { waits.push(ms); } });
  assert.deepEqual(waits, [12_000], 'the provider asked for 12 s, longer than the first short wait');
  assert.deepEqual(RETRY_WAITS.length, 3);
  const q = await provider(t, [{ tool: true }, { status: 429, retryAfter: 3600 }]);
  await assert.rejects(run({ baseUrl: q.baseUrl }), /answered 429/);
  assert.equal(q.seen.length, 2, 'an hour is a cool-down for the app to handle, not a wait here');
});

test('A1: Stop during the wait makes no new call to the provider', async (t) => {
  const p = await provider(t, [{ tool: true }, 500, { text: 'never' }]);
  const stop = new AbortController();
  await assert.rejects(run({ baseUrl: p.baseUrl, signal: stop.signal, sleep: async () => { stop.abort(); } }), /answered 500/);
  assert.equal(p.seen.length, 2, 'the step and the failed round; nothing after Stop');
});

test('A2: the conversation is sized to the model\'s window: a small window gets compacted, not overflowed', async (t) => {
  assert.equal(contextCharsFor(8192), Math.floor(8192 * 3 * 0.6));
  assert.equal(contextCharsFor(1_000_000), 1_000_000);
  assert.equal(contextCharsFor(null, true), 240_000);
  assert.equal(contextCharsFor(null, false), 100_000);
  assert.equal(contextCharsFor(500), 12_000);
  const big = 'x'.repeat(30_000);
  const p = await provider(t, [...Array(12).fill({ tool: true }), { text: 'done' }]);
  const out = await run({ baseUrl: p.baseUrl, runTool: async () => big, maxToolRounds: 20, contextChars: contextCharsFor(8192) });
  assert.equal(out, 'done');
  const last = JSON.stringify(p.seen.at(-1).messages).length;
  const full = 12 * big.length;
  assert.ok(last < full / 2, `the last request (${last} chars) is far smaller than all twelve answers whole (${full})`);
});

test('N1: the closing report (out of steps) is asked again when the provider is busy, so a long job keeps its summary', async (t) => {
  const p = await provider(t, [{ tool: true }, 429, { text: 'summary of the job' }]);
  const out = await run({ baseUrl: p.baseUrl, maxToolRounds: 1 });
  assert.equal(out, 'summary of the job');
  assert.equal(p.seen.length, 3, 'the step, the busy closing report, the retry');
});

test('N2: the tool list counts against the window: many tools leave less room for the conversation', async (t) => {
  const big = 'x'.repeat(30_000);
  const many = Array.from({ length: 40 }, (_, i) => ({ type: 'function', function: { name: `tool_${i}`, description: 'd'.repeat(2_000), parameters: { type: 'object', properties: {} } } }));
  const steps = [...Array(12).fill({ tool: true }), { text: 'done' }];
  const size = async (tools) => { const p = await provider(t, steps); await run({ baseUrl: p.baseUrl, tools, runTool: async () => big, maxToolRounds: 20, contextChars: 100_000 }); return JSON.stringify(p.seen.at(-1).messages).length; };
  const withFew = await size(TOOL); const withMany = await size(many);
  assert.ok(withMany < withFew, `with 40 tools the conversation is kept smaller (${withMany} < ${withFew})`);
});

test('the 3 request limit for server errors counts errors in a row: a success sets it back to zero', async (t) => {
  const p = await provider(t, [{ tool: true }, 500, { tool: true }, 500, { tool: true }, 500, { text: 'finished' }]);
  const serverErrors = { left: 3, max: 3 };
  assert.equal(await run({ baseUrl: p.baseUrl, onRetry: () => {}, serverErrors }), 'finished', 'three separate errors in a long job do not end it');
  assert.equal(p.seen.length, 7);
  assert.equal(3 - serverErrors.left, 0, 'nothing in a row after the answer');
});

test('a message with nothing but server errors gets 3 requests, counting what earlier models used', async (t) => {
  const p = await provider(t, [500]);
  const serverErrors = { left: 3, max: 3 };
  await assert.rejects(run({ baseUrl: p.baseUrl, onRetry: () => {}, serverErrors }), /answered 500/);
  assert.equal(p.seen.length, 3);
  const q = await provider(t, [500]);
  await assert.rejects(run({ baseUrl: q.baseUrl, onRetry: () => {}, serverErrors: { left: 1, max: 3 } }), /answered 500/);
  assert.equal(q.seen.length, 1);
});
