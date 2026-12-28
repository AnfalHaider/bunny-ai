// Thinking used up the whole reply after steps were taken: one more try with less thinking (where the provider's field is documented), then a plain report of the saved files. Invented folder, scripted provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { streamChat } from '../src/server/chat.js';
import { lessThinkingBody } from '../src/providers/thinking.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const EMPTY = { empty: true }; // the reply limit reached with nothing to show
const write = (path) => ({ name: 'write_file', args: { path, content: 'x' } });

async function chat(t, script) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-room-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = [];
  const queue = [...script];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Finished.';
      const choice = step === EMPTY ? { delta: {}, finish_reason: 'length' }
        : typeof step === 'string' ? { delta: { content: step } }
          : { delta: { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] } };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'room' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto');
  await patch('folder', dir);
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'Write a.txt', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const stream = await res.text();
  const notices = [...stream.matchAll(/^event: notice\ndata: (.*)$/gm)].map((m) => JSON.parse(m[1]).text);
  const messages = (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).messages;
  return { seen, notices, last: messages.at(-1), messages };
}
const note = /ran out of room while thinking\. Do not plan again/;
const said = (body) => JSON.stringify(body.messages);

test('empty twice after a step, then an answer: one reply, a notice, and one try with less thinking', async (t) => {
  const c = await chat(t, [write('a.txt'), EMPTY, EMPTY, 'All done.']);
  assert.equal(c.last.kind ?? 'text', 'text');
  assert.match(c.last.content, /All done\./);
  assert.ok(c.notices.some((n) => /ran out of room/.test(n)), c.notices.join('|'));
  assert.match(said(c.seen[3]), note);
  assert.match(said(c.seen[3]), /Files saved so far: a\.txt/);
  assert.equal(c.seen[3].reasoning_effort, 'low');
  for (const body of c.seen.slice(0, 3)) assert.equal(body.reasoning_effort, undefined);
});

test('empty three times: the reply ends with a report that names the saved files', async (t) => {
  const c = await chat(t, [write('a.txt'), EMPTY, EMPTY, EMPTY]);
  assert.equal(c.seen.length, 4);
  assert.notEqual(c.last.kind, 'error');
  assert.match(c.last.content, /ran out of room/);
  assert.match(c.last.content, /a\.txt/);
});

test('with no step taken, the error is as before', async (t) => {
  const c = await chat(t, [EMPTY, EMPTY]);
  assert.equal(c.seen.length, 2);
  assert.equal(c.last.kind, 'error');
  assert.match(c.last.content, /used up its whole reply limit/);
});

test('never a second time in one reply', async (t) => {
  const c = await chat(t, [write('a.txt'), EMPTY, EMPTY, write('b.txt'), EMPTY, EMPTY]);
  assert.equal(c.seen.length, 6);
  assert.equal(c.seen.filter((b) => note.test(said(b))).length, 1);
  assert.equal(c.last.kind, 'error');
});

test('the lower field goes only to a documented provider, host and model', () => {
  assert.deepEqual(lessThinkingBody('openai', 'https://api.openai.com/v1', 'gpt-5'), { reasoning_effort: 'low' });
  assert.deepEqual(lessThinkingBody('openrouter', 'https://openrouter.ai/api/v1', 'x'), { reasoning: { effort: 'low' } });
  assert.equal(lessThinkingBody('custom-mine', 'http://127.0.0.1:1/v1', 'x'), null);
  const nvidia = 'https://integrate.api.nvidia.com/v1';
  const model = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';
  assert.deepEqual(lessThinkingBody('nvidia', nvidia, model), { reasoning_budget: 1024 });
  assert.deepEqual(lessThinkingBody('nvidia', nvidia, model, { [`integrate.api.nvidia.com|${model}`]: 0 }), { reasoning_budget: 0 }, "a smaller cap of the person's own stays");
  assert.equal(lessThinkingBody('nvidia', nvidia, 'another-model'), null);
});

test('on the one extra try, any 400 drops the thinking field', async () => {
  const bodies = [];
  const call = { delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'look', arguments: '{}' } }] } };
  const empty = { delta: {}, finish_reason: 'length' };
  const sse = (choice) => new Response(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`, { status: 200 });
  const fetchImpl = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    const n = bodies.length;
    return n === 4 ? new Response('{"error":{"message":"Bad request"}}', { status: 400 }) : sse([call, empty, empty, null, { delta: { content: 'ok' } }][n - 1]);
  };
  let out = '';
  for await (const d of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl, tools: [{ type: 'function', function: { name: 'look', parameters: {} } }], runTool: async () => 'seen', onOutOfRoom: () => ({ files: [], lessBody: { reasoning_effort: 'low' } }) })) out += d;
  assert.match(out, /ok/);
  assert.equal(bodies[3].reasoning_effort, 'low');
  assert.equal(bodies[4].reasoning_effort, undefined);
});

test('with no documented field, the extra try sends no thinking field', async () => {
  const bodies = [];
  const frames = [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'look', arguments: '{}' } }] } }, { delta: {}, finish_reason: 'length' }, { delta: {}, finish_reason: 'length' }, { delta: { content: 'ok' } }];
  const fetchImpl = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(`data: ${JSON.stringify({ choices: [frames[bodies.length - 1]] })}\n\ndata: [DONE]\n\n`, { status: 200 });
  };
  let out = '';
  for await (const d of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl, tools: [{ type: 'function', function: { name: 'look', parameters: {} } }], runTool: async () => 'seen', onOutOfRoom: () => ({ files: [], lessBody: null }) })) out += d;
  assert.match(out, /ok/);
  for (const key of ['reasoning_effort', 'reasoning', 'thinking', 'reasoning_budget']) assert.equal(bodies[3][key], undefined);
  assert.match(said(bodies[3]), /Files saved so far: none/);
});
