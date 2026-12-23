import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat, parseTextToolCalls } from '../src/server/chat.js';

const names = new Set(['read_file']);
const required = new Map([['read_file', ['path']]]);

test('a bare call with all the required arguments is a call', () => {
  const calls = parseTextToolCalls('read_file {"path": "a.txt"}', null, names, required);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].function.name, 'read_file');
});

test('a bare call missing a required argument stays text', () => {
  assert.equal(parseTextToolCalls('read_file {"file": "a.txt"}', null, names, required).length, 0);
  assert.equal(parseTextToolCalls('read_file {}', null, names, required).length, 0);
});

test('a tool with no required arguments still takes a bare call', () => {
  assert.equal(parseTextToolCalls('look {}', null, new Set(['look']), new Map([['look', []]])).length, 1);
});

test('through the reply: an incomplete bare call is shown and nothing runs', async () => {
  const tools = [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } }];
  const fetchImpl = async () => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: 'read_file {"file": "a.txt"}' } }] })}\n\ndata: [DONE]\n\n`)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  const ran = []; const shown = [];
  for await (const p of streamChat({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'go' }], fetchImpl, tools, runTool: async (c) => { ran.push(c.name); return 'ok'; } })) shown.push(p);
  assert.deepEqual(ran, []);
  assert.equal(shown.join(''), 'read_file {"file": "a.txt"}');
});
