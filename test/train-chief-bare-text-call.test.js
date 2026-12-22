import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat, parseTextToolCalls } from '../src/server/chat.js';

const offered = new Set(['read_file', 'look']);
const bare = (text) => parseTextToolCalls(text, null, offered);

test('a reply that is only a tool name and one JSON object is that call', () => {
  const calls = bare('  read_file {"path":"a.txt"}\n');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].function.name, 'read_file');
  assert.deepEqual(JSON.parse(calls[0].function.arguments), { path: 'a.txt' });
  assert.equal(bare('look{}').length, 1);
});
test('anything else is not a call', () => {
  for (const text of [
    'I will use read_file {"path":"a.txt"} now', 'Let me read_file {"path":"a.txt"}', 'read_file {"path":"a.txt"} and then more',
    '```\nread_file {"path":"a.txt"}\n```', 'read_file {"path":"a.txt"}\nlook {}', 'delete_all {"path":"a.txt"}',
    'read_file {"path":', 'read_file [1,2]', 'read_file "a.txt"', 'read_file',
  ]) assert.equal(bare(text).length, 0, text);
  assert.equal(parseTextToolCalls('read_file {"path":"a.txt"}', null).length, 0, 'without the offered names nothing is taken');
});

function scriptedFetch(texts) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const text = texts[Math.min(calls.length - 1, texts.length - 1)];
    const frames = [`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`, 'data: [DONE]\n\n'];
    const body = new ReadableStream({ start(c) { const e = new TextEncoder(); for (const f of frames) c.enqueue(e.encode(f)); c.close(); } });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return { fetchImpl, calls };
}
const tools = ['read_file', 'look'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }));
async function chat(texts) {
  const { fetchImpl, calls } = scriptedFetch(texts);
  const ran = [];
  const out = [];
  for await (const p of streamChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl, tools, runTool: async (c) => { ran.push(c); return 'ok'; } })) out.push(p);
  return { ran, calls, out: out.join('') };
}
test('the chat runs a bare call through runTool and keeps the raw text out of the conversation', async () => {
  const { ran, calls } = await chat(['read_file {"path":"a.txt"}', 'Done']);
  assert.equal(ran.length, 1);
  assert.equal(ran[0].name, 'read_file');
  const assistant = calls[1].messages.find((m) => m.role === 'assistant');
  assert.ok(!assistant.content, 'the call is not left in the conversation as text');
  assert.equal(assistant.tool_calls.length, 1);
});
test('the chat runs nothing for a sentence, an unknown tool or broken JSON', async () => {
  for (const text of ['I could call read_file {"path":"a.txt"} for you.', 'wipe {"path":"a.txt"}', 'read_file {"path":']) {
    const { ran } = await chat([text]);
    assert.equal(ran.length, 0, text);
  }
});