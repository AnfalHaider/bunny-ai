// A model's thinking, its details and a tool call's signature go back only to the provider that made them. A move to another provider (by hand, by Auto or
// after a failure) is a new request built from the saved chat, so both are tested: what is saved, and what a request built from it carries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { streamChat } from '../src/server/chat.js';
import { createSessionStore } from '../src/server/sessions.js';
import { toModelMessage } from '../src/server/attachments.js';
import { withReasoning } from '../src/providers/reasoning.js';

const frame = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\n`;
const sse = (frames) => new Response(`${frames}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
const MARKS = /reasoning_details|extra_content|thought_signature|reasoning_content|invented-secret-thought/;

test('details and a signature from one reply\'s tool round are not left in what the next request is built from', async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push({ url: String(url), body: init.body });
    if (bodies.length !== 1) return sse(frame({ content: 'Done.' }, 'stop'));
    return sse(frame({ reasoning_details: [{ type: 'reasoning.encrypted', data: 'invented-secret-thought', index: 0 }] })
      + frame({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'look', arguments: '{}' }, extra_content: { google: { thought_signature: 'invented-secret-thought' } } }] }, 'tool_calls'));
  };
  const messages = [{ role: 'user', content: 'look' }];
  const tools = [{ type: 'function', function: { name: 'look', parameters: { type: 'object' } } }];
  for await (const _ of streamChat({ baseUrl: 'http://one.invalid/v1', model: 'm', messages, tools, runTool: async () => 'seen', fetchImpl })) { /* drain */ }
  assert.match(bodies[1].body, /extra_content/, 'the same provider gets them back');
  for await (const _ of streamChat({ baseUrl: 'http://two.invalid/v1', model: 'm2', messages, fetchImpl })) { /* drain */ }
  assert.equal(bodies.at(-1).url.startsWith('http://two.invalid/'), true);
  assert.doesNotMatch(bodies.at(-1).body, MARKS);
});

test('a saved reply keeps no details or signature, and its thinking goes only to the provider and model that wrote it', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-think-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createSessionStore({ dir });
  const { id } = await store.create();
  await store.append(id, { role: 'assistant', content: 'answer', providerId: 'deepseek', model: 'm', thinking: 'invented-secret-thought', reasoning_content: 'x', reasoning_details: [{}], extra_content: {}, tool_calls: [{ extra_content: {} }] });
  const [saved] = (await store.get(id)).messages;
  for (const key of ['reasoning_content', 'reasoning_details', 'extra_content', 'tool_calls']) assert.equal(saved[key], undefined, key);
  const sent = (providerId, model) => JSON.stringify(withReasoning(toModelMessage(saved, {}), saved, providerId, model));
  assert.match(sent('deepseek', 'm'), /invented-secret-thought/);
  for (const [providerId, model] of [['openrouter', 'm'], ['google', 'm'], ['moonshot', 'kimi-k3'], ['deepseek', 'other'], ['bunny-local', 'm']]) assert.doesNotMatch(sent(providerId, model), MARKS, `${providerId} ${model}`);
});

test('a chat\'s history is built for the provider and model of this request', async () => {
  const app = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /buildHistory\(session\.messages, \(m\) => withReasoning\(toModelMessage\(m, [^\n]*\), m, providerId, model\)\);/);
});
