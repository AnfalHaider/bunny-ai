// Tool calls cut off by the reply limit end a reply only when they come in a row: a round whose calls ran starts the count again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';
import { workspaceToolDefinitions } from '../src/server/workspace.js';

const CUT = { delta: { tool_calls: [{ index: 0, id: 'x', function: { name: 'look', arguments: '{"path":"a' } }] }, finish_reason: 'length' };
const GOOD = { delta: { tool_calls: [{ index: 0, id: 'g', function: { name: 'look', arguments: '{}' } }] } };
const DONE = { delta: { content: 'done' } };

async function reply(frames) {
  let n = 0; let ran = 0;
  const fetchImpl = async () => new Response(`data: ${JSON.stringify({ choices: [frames[n++]] })}\n\ndata: [DONE]\n\n`, { status: 200 });
  let out = '';
  for await (const d of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl, maxToolRounds: 20,tools: [{ type: 'function', function: { name: 'look', parameters: {} } }], runTool: async () => `seen ${ran += 1}` })) out += d;
  return { out, ran };
}

test('four cut calls with calls that ran between them: the reply goes on', async () => {
  const r = await reply([CUT, GOOD, CUT, GOOD, CUT, GOOD, CUT, DONE]);
  assert.match(r.out, /done/);
  assert.equal(r.ran, 3);
});

test('four cut calls in a row: the error as before', async () => {
  await assert.rejects(reply([CUT, CUT, CUT, CUT, DONE]), /kept running out of room/);
});

test('write_file says to send a long file in parts', () => {
  const def = workspaceToolDefinitions().find((d) => d.function.name === 'write_file');
  assert.match(def.function.description, /long file in parts.*append_file/);
});
