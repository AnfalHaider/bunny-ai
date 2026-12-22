import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

// Each round of the scripted provider is a list of text pieces, sent one by one as separate frames.
function scriptedFetch(rounds) {
  let n = 0;
  return async () => {
    const pieces = rounds[Math.min(n++, rounds.length - 1)];
    const frames = [...pieces.map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`), 'data: [DONE]\n\n'];
    const body = new ReadableStream({ start(c) { const e = new TextEncoder(); for (const f of frames) c.enqueue(e.encode(f)); c.close(); } });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
}
const tools = ['read_file', 'look'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }));
async function chat(rounds) {
  const ran = [];
  const shown = [];
  for await (const p of streamChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl: scriptedFetch(rounds), tools, runTool: async (c) => { ran.push(c.name); return 'ok'; } })) shown.push(p);
  return { ran, shown: shown.join('') };
}

test('a bare call arriving in pieces is never shown to the person', async () => {
  const { ran, shown } = await chat([['read', '_file {"pa', 'th":"a.txt"}'], ['Done']]);
  assert.deepEqual(ran, ['read_file']);
  assert.equal(shown, 'Done');
});
test('a normal reply that starts with a tool name is shown in full', async () => {
  for (const pieces of [['look at the ', 'results: all fine'], ['loo', 'k at the results'], ['look', ' closely'], ['read_file is the tool I would use here.'], ['look {not json} at that']]) {
    const { ran, shown } = await chat([pieces]);
    assert.equal(shown, pieces.join(''), pieces.join('|'));
    assert.equal(ran.length, 0);
  }
});
test('a reply that is only a tool name is shown in full when the reply ends', async () => {
  const { ran, shown } = await chat([['look']]);
  assert.equal(shown, 'look');
  assert.equal(ran.length, 0);
});
test('an ordinary reply is shown piece by piece as before', async () => {
  const seen = [];
  for await (const p of streamChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl: scriptedFetch([['Hello ', 'there ', 'friend']]), tools, runTool: async () => 'ok' })) seen.push(p);
  assert.deepEqual(seen, ['Hello ', 'there ', 'friend']);
});