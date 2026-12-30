// Rules single providers have, checked against a stand-in provider with invented chats. None of them has been tried with the real service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

const frame = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\n`;
const sse = (frames) => new Response(`${frames}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
const TOOLS = [{ type: 'function', function: { name: 'look', description: 'Look', parameters: { type: 'object', properties: {} } } }];

/** One reply that uses a tool, then answers. Returns the request bodies as sent. */
async function toolRound(callExtra = {}, delta = {}) {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length > 1) return sse(frame({ content: 'Done.' }, 'stop'));
    return sse((Object.keys(delta).length ? frame(delta) : '')
      + frame({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'look', arguments: '{}' }, ...callExtra }] }, 'tool_calls'));
  };
  for await (const _ of streamChat({ baseUrl: 'http://stand-in.invalid/v1', model: 'm', messages: [{ role: 'user', content: 'look' }], tools: TOOLS, runTool: async () => 'seen', fetchImpl }));
  return bodies;
}

/** A whole plain reply from `answer()`, with the number of requests made. */
async function reply(answer, more = {}) {
  let asked = 0; let text = ''; let error = null;
  const fetchImpl = async () => { asked += 1; return answer(asked); };
  try {
    for await (const piece of streamChat({ baseUrl: 'http://stand-in.invalid/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl, ...more })) text += piece;
  } catch (err) { error = err; }
  return { asked, text, error };
}

test('Gemini: the thought signature of a tool call goes back with it', async () => {
  const extra_content = { google: { thought_signature: 'invented-signature' } };
  const bodies = await toolRound({ extra_content });
  assert.deepEqual(bodies[1].messages.find((m) => m.tool_calls).tool_calls[0].extra_content, extra_content);
});

test('OpenRouter: reasoning_details goes back unchanged during tool use', async () => {
  const reasoning_details = [{ type: 'reasoning.encrypted', data: 'invented', id: 'c1', index: 0 }];
  const bodies = await toolRound({}, { reasoning_details });
  assert.deepEqual(bodies[1].messages.find((m) => m.tool_calls).reasoning_details, reasoning_details);
});

test('OpenAI: its own service is sent max_completion_tokens; others keep max_tokens', async () => {
  for (const [baseUrl, key] of [['https://api.openai.com/v1', 'max_completion_tokens'], ['http://stand-in.invalid/v1', 'max_tokens']]) {
    const bodies = [];
    const fetchImpl = async (url, init) => { bodies.push(JSON.parse(init.body)); return sse(frame({ content: 'Hi.' }, 'stop')); };
    for await (const _ of streamChat({ baseUrl, model: 'o4-mini', messages: [{ role: 'user', content: 'hello' }], fetchImpl }));
    assert.equal(bodies[0][key], 4096);
    assert.equal(Object.keys(bodies[0]).filter((k) => k.startsWith('max_')).length, 1);
  }
});

test('a reply that ends in an error is an error, not a finished reply', async () => {
  for (const reason of ['error', 'network_error']) {
    const out = await reply(() => sse(frame({ content: 'Half' }, reason)));
    assert.equal(out.text, 'Half');
    assert.equal(out.error?.code, 'chat.http', reason);
    assert.match(out.error.message, /ended the reply with an error/);
  }
});

test('"sensitive" is a refusal, and a full window is said in words', async () => {
  assert.equal((await reply(() => sse(frame({}, 'sensitive')))).error?.code, 'chat.refused');
  assert.match((await reply(() => sse(frame({}, 'model_context_window_exceeded')))).error?.message ?? '', /model_context_window_exceeded/);
  const cut = await reply(() => sse(frame({ content: 'Most of it' }, 'model_context_window_exceeded')));
  assert.equal(cut.error, null);
  assert.equal(cut.text, 'Most of it');
});

const busy = (body, status = 429) => new Response(JSON.stringify(body), { status });

test('Google says how long to wait in the body: that wait is used', async () => {
  const waits = [];
  const out = await reply((n) => (n > 1 ? sse(frame({ content: 'Hi.' }, 'stop'))
    : busy([{ error: { message: 'Resource exhausted', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '12.5s' }] } }])),
  { onRetry: () => {}, sleep: async (ms) => { waits.push(ms); } });
  assert.equal(out.text, 'Hi.');
  assert.deepEqual(waits, [12_500]);
});

test('a refused certificate is not asked again', async () => {
  const out = await reply(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'CERT_HAS_EXPIRED' } }); }, { onRetry: () => {}, sleep: async () => {} });
  assert.equal(out.asked, 1);
  assert.equal(out.error?.code, 'chat.unreachable');
  assert.match(out.error.message, /certificate was refused \(CERT_HAS_EXPIRED\)/);
});
