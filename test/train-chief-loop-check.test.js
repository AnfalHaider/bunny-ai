import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

function scriptedFetch(bodies) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const frames = bodies[Math.min(calls.length - 1, bodies.length - 1)];
    const body = new ReadableStream({ start(c) { const e = new TextEncoder(); for (const f of frames) c.enqueue(e.encode(f)); c.close(); } });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return { fetchImpl, calls };
}
const call = (name) => [`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c_${name}`, function: { name, arguments: '{}' } }] } }] })}\n\n`, 'data: [DONE]\n\n'];
const done = [`data: ${JSON.stringify({ choices: [{ delta: { content: 'Done' } }] })}\n\n`, 'data: [DONE]\n\n'];
const tools = ['look', 'other', 'read_process'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }));
const NOTE = /already did this call and got the same answer/;

async function run(names, answer) {
  const { fetchImpl, calls } = scriptedFetch([...names.map(call), done]);
  let n = 0;
  const parts = [];
  for await (const p of streamChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl, tools, maxToolRounds: 20, runTool: async ({ name }) => answer(name, n++) })) parts.push(p);
  assert.equal(parts.join(''), 'Done', 'the reply is not stopped by the check');
  return calls.at(-1).messages.filter((m) => m.role === 'tool').map((m) => m.content);
}

test('A, B, A, B, A, B with the same answers: the third time gets one reminder', async () => {
  const out = await run(['look', 'other', 'look', 'other', 'look', 'other'], (name) => `answer of ${name}`);
  assert.deepEqual(out.map((c) => NOTE.test(c)), [false, false, false, false, true, true]);
  assert.match(out[4], /^answer of look\n\n/);
});
test('the same call three times in a row gets the reminder on the third', async () => {
  const out = await run(['look', 'look', 'look'], () => 'same');
  assert.deepEqual(out.map((c) => NOTE.test(c)), [false, false, true]);
});
test('a call whose answer changed is not a repeat', async () => {
  const out = await run(['look', 'other', 'look', 'other', 'look', 'other'], (name, n) => `answer ${n}`);
  assert.ok(out.every((c) => !NOTE.test(c)));
});
test('a tool that waits for a running program is never counted', async () => {
  const out = await run(['read_process', 'read_process', 'read_process', 'read_process'], () => 'no new output');
  assert.ok(out.every((c) => !NOTE.test(c)));
});