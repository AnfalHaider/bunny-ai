/** The same call written with its arguments in another order is still the same call, and one empty first answer is asked for again. A stubbed provider, no network. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

const TOOL = [{ type: 'function', function: { name: 'look', description: 'l', parameters: { type: 'object', properties: {} } } }];
const sse = (delta, finish) => new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish ?? null }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
async function run(replies, opts = {}) {
  let asked = 0; let out = '';
  const fetchImpl = async () => replies(asked++);
  for await (const d of streamChat({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm', messages: [{ role: 'user', content: 'go' }], tools: TOOL, runTool: async () => 'seen', fetchImpl, ...opts })) out += d;
  return { out, asked };
}

test('the same call with its arguments in another order counts as a repeat', async () => {
  const args = ['{"a":1,"b":{"c":2,"d":3}}', '{"b":{"d":3,"c":2},"a":1}', '{ "a": 1, "b": {"c":2,"d":3} }'];
  const kinds = [];
  await run((n) => (n < 3 ? sse({ tool_calls: [{ index: 0, id: `c${n}`, function: { name: 'look', arguments: args[n] } }] }) : sse({ content: 'done' })),
    { onLimit: async ({ kind }) => { kinds.push(kind); return false; } });
  assert.deepEqual(kinds, ['repeat']);
});

test('one empty first answer is asked for again', async () => {
  const r = await run((n) => (n === 0 ? sse({ content: '' }, 'stop') : sse({ content: 'here' })));
  assert.equal(r.out, 'here');
  assert.equal(r.asked, 2);
});

test('two empty answers still fail, and a reply stopped by the length limit or a filter is not asked again', async () => {
  let asked = 0;
  await assert.rejects(run(() => { asked += 1; return sse({ content: '' }, 'stop'); }), /empty reply/);
  assert.equal(asked, 2);
  asked = 0;
  await assert.rejects(run(() => { asked += 1; return sse({ content: '' }, 'content_filter'); }), /declined/);
  assert.equal(asked, 1);
});
