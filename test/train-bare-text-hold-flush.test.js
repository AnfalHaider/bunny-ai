import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

// Each round is a list of frames: a string is some words, { call } is a real (native) tool call.
function scriptedFetch(rounds) {
  let n = 0;
  return async () => {
    const pieces = rounds[Math.min(n++, rounds.length - 1)];
    const delta = (p) => (typeof p === 'string' ? { content: p } : { tool_calls: [{ index: 0, id: 'c1', function: { name: p.call, arguments: '{}' } }] });
    const frames = [...pieces.map((p) => `data: ${JSON.stringify({ choices: [{ delta: delta(p) }] })}\n\n`), 'data: [DONE]\n\n'];
    const body = new ReadableStream({ start(c) { const e = new TextEncoder(); for (const f of frames) c.enqueue(e.encode(f)); c.close(); } });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
}
const tools = ['read_file', 'look'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }));
async function chat(rounds) {
  const ran = []; const shown = [];
  for await (const p of streamChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl: scriptedFetch(rounds), tools, runTool: async (c) => { ran.push(c.name); return 'ok'; } })) shown.push(p);
  return { ran, shown: shown.join('') };
}

test('words held back while they could be a bare call are shown when a real tool call comes in the same round', async () => {
  const { ran, shown } = await chat([['look ', { call: 'read_file' }], ['Done']]);
  assert.deepEqual(ran, ['read_file']);
  assert.match(shown, /^look\s*Done$/);
});
test('a round with only a real tool call shows nothing extra', async () => {
  const { ran, shown } = await chat([[{ call: 'read_file' }], ['Done']]);
  assert.deepEqual(ran, ['read_file']);
  assert.equal(shown, 'Done');
});
test('a plan written as JSON beside a real tool call is not shown', async () => {
  const { shown } = await chat([['[{"text":"a","state":"todo"}]', { call: 'read_file' }], ['Done']]);
  assert.equal(shown, 'Done');
});
test('a bare call written beside the real one is not shown', async () => {
  const { ran, shown } = await chat([['read_file {"path":"a.txt"}', { call: 'read_file' }], ['Done']]);
  assert.deepEqual(ran, ['read_file']);
  assert.equal(shown, 'Done');
});