/** One tool result takes at most about half of a small model's room, and says what was left out. A stubbed provider, no network. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat, RESULT_LIMIT } from '../src/server/chat.js';

const TOOL = [{ type: 'function', function: { name: 'read_file', description: 'r', parameters: { type: 'object', properties: {} } } }];
const sse = (delta) => new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });

async function sentResult(result, contextChars) {
  let sent = null;
  const fetchImpl = async (_url, init) => {
    const tool = JSON.parse(init.body).messages.find((m) => m.role === 'tool');
    if (!tool) return sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_file', arguments: '{}' } }] });
    sent = tool.content;
    return sse({ content: 'done' });
  };
  for await (const _ of streamChat({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm', messages: [{ role: 'user', content: 'go' }], tools: TOOL, runTool: async () => result, fetchImpl, contextChars })) { /* drain */ }
  return sent;
}
const numbered = Array.from({ length: 2000 }, (_, i) => `${i + 1}: ${'x'.repeat(40)}`).join('\n');

test('in a small window a long read is cut to about half of it and names the lines left out', async () => {
  const got = await sentResult(numbered, 28_800);
  assert.ok(got.length < 17_000, `${got.length}`);
  assert.match(got, /\[Lines \d+ to \d+ were left out; read them with start_line/);
});

test('other long results are cut the same way, and say so', async () => {
  const got = await sentResult('y'.repeat(40_000), 28_800);
  assert.ok(got.length < 14_700, `${got.length}`);
  assert.match(got, /Cut to 14400 characters to fit this model/);
});

test('a large or unknown window keeps the usual limit', async () => {
  const long = 'y'.repeat(40_000);
  assert.equal(await sentResult(long, 240_000), long);
  assert.equal(await sentResult(long, 0), long);
  assert.ok((await sentResult('y'.repeat(RESULT_LIMIT + 5000), 240_000)).length <= RESULT_LIMIT + 200);
});

test('a very small window still gets a usable piece', async () => {
  const got = await sentResult('y'.repeat(40_000), 3_000);
  assert.ok(got.length >= 4_000 && got.length < 4_300, `${got.length}`);
});
