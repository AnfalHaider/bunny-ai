// DeepSeek asks for the thinking of earlier turns back when a request carries tools, or it answers 400. Invented chats, stand-in provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memorySecretStore } from '../src/providers/connections.js';
import { withReasoning } from '../src/providers/reasoning.js';
import { startApp, post, json } from './helpers.js';

const line = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\n`;
const REFUSAL = 'The `reasoning_content` in the thinking mode must be passed back to the API.';
const thinkingOff = (body) => body.thinking?.type === 'disabled';

/** Like the guide: with tools and thinking on, every earlier assistant turn must carry the thinking this stand-in sent with it. */
async function standIn(t) {
  const bodies = [];
  const refused = [];
  let replies = 0;
  const sent = new Set();
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.method !== 'POST') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"deepseek-v4-pro"}]}'); return; }
      const body = JSON.parse(raw);
      bodies.push(body);
      if (!body.tools?.length) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`${line({ content: 'A title' }, 'stop')}data: [DONE]\n\n`); return; }
      // A reply of several rounds is one message in Bunny's history: its thoughts, in order, joined.
      const known = (text) => typeof text === 'string' && text.length > 0 && [...sent].reduce((rest, one) => rest.replace(one, ''), text) === '';
      const bad = !thinkingOff(body) && body.messages.some((m) => m.role === 'assistant' && !known(m.reasoning_content));
      if (bad) { refused.push(body); }
      if (bad) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: REFUSAL } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      replies += 1;
      const thought = `thought number ${replies}`;
      let out = '';
      if (!thinkingOff(body)) { sent.add(thought); out += line({ reasoning_content: thought }); }
      const last = body.messages.at(-1);
      if (last.role === 'user' && /look/.test(last.content)) {
        out += line({ tool_calls: [{ index: 0, id: `c${replies}`, function: { name: 'search_memory', arguments: '{"query":"kettle"}' } }] }, 'tool_calls');
      } else {
        out += line({ content: `Answer ${replies}.` }, 'stop');
      }
      res.end(`${out}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { bodies, refused, url: `http://127.0.0.1:${server.address().port}/v1` };
}

async function open(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-reasoning-'));
  t.after(() => rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false }));
  return { dataDir, fake: false, secretStore: memorySecretStore(), ...options };
}

const say = async (base, id, content, providerId = 'deepseek') => {
  const res = await fetch(`${base}/api/sessions/${id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, providerId, model: 'deepseek-v4-pro' }) });
  return res.text();
};
const asked = (bodies) => bodies.filter((b) => b.tools?.length);
const assistants = (body) => body.messages.filter((m) => m.role === 'assistant');

test('a tool step, a second message, and the chat reopened after a restart', async (t) => {
  const stub = await standIn(t);
  const options = await open(t);
  const first = await startApp(t, options);
  await post(first.base, '/api/providers/deepseek/connect', { apiKey: 'sk-test-000000000000', baseUrl: stub.url });
  const { body: session } = await post(first.base, '/api/sessions', { title: 'kettle' });

  assert.match(await say(first.base, session.id, 'look for the kettle'), /Answer 2\./);
  const inReply = asked(stub.bodies).at(-1);
  assert.equal(assistants(inReply).at(-1).reasoning_content, 'thought number 1');

  assert.match(await say(first.base, session.id, 'and now?'), /Answer 3\./);
  assert.equal(assistants(asked(stub.bodies).at(-1))[0].reasoning_content, 'thought number 1thought number 2');

  const second = await startApp(t, options);
  assert.match(await say(second.base, session.id, 'still there?'), /Answer 4\./);
  assert.equal(asked(stub.bodies).some(thinkingOff), false, 'thinking stayed on');
});

test('an older chat with no saved thinking is answered, with thinking off for that request', async (t) => {
  const stub = await standIn(t);
  const { base } = await startApp(t, await open(t));
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: stub.url });
  await post(base, '/api/providers/deepseek/connect', { apiKey: 'sk-test-000000000000', baseUrl: stub.url });
  const { body: session } = await post(base, '/api/sessions', { title: 'older' });

  await say(base, session.id, 'hello', 'openai'); // its thinking belongs to another provider
  const before = stub.bodies.length;
  assert.match(await say(base, session.id, 'and now?'), /made with thinking off[\s\S]*Answer \d|Answer \d/);
  const mine = stub.bodies.slice(before).filter((b) => b.tools?.length);
  assert.equal(mine.some((b) => assistants(b).some((m) => m.reasoning_content)), false, 'another provider\'s thinking is not sent');
  assert.equal(thinkingOff(mine.at(-1)), true);
  const { body: chat } = await json(base, `/api/sessions/${session.id}`);
  assert.equal(chat.messages.some((m) => m.kind === 'error'), false);
  // the next message: no second refusal and no second notice
  const again = await say(base, session.id, 'and again?');
  assert.match(again, /Answer \d/);
  assert.equal(stub.refused.length, 1, 'one refused request, not one per message');
  assert.doesNotMatch(again, /thinking off/);
});

test('a provider whose rules do not ask for it is sent none', async (t) => {
  const stub = await standIn(t);
  const { base } = await startApp(t, await open(t));
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: stub.url });
  const { body: session } = await post(base, '/api/sessions', { title: 'other' });
  await say(base, session.id, 'hello', 'openai');
  await say(base, session.id, 'again', 'openai');
  assert.equal(stub.bodies.some((b) => b.messages.some((m) => 'reasoning_content' in m)), false);
});

test('thinking goes only to the provider and model the chat file names, and not after a cut reply', () => {
  const stored = { role: 'assistant', providerId: 'deepseek', model: 'deepseek-v4-pro', thinking: 'mine' };
  const out = { role: 'assistant', content: 'Hi' };
  const given = (change, providerId = 'deepseek', model = 'deepseek-v4-pro') => withReasoning(out, { ...stored, ...change }, providerId, model).reasoning_content;
  assert.equal(given({}), 'mine');
  assert.equal(given({}, 'deepseek', 'deepseek-flash'), undefined, 'a model switch');
  assert.equal(given({}, 'custom-mine'), undefined, 'a custom endpoint with the same model name');
  assert.equal(given({ providerId: 'custom-mine' }), undefined, 'written elsewhere');
  assert.equal(given({ providerId: undefined }), undefined);
  assert.equal(given({ kind: 'partial' }), undefined, 'a cut reply');
  assert.equal(given({ thinking: 'x'.repeat(40_000) }), undefined, 'thinking that may be cut');
});

test('an edited reply keeps no thinking', async (t) => {
  const stub = await standIn(t);
  const { base } = await startApp(t, await open(t));
  await post(base, '/api/providers/deepseek/connect', { apiKey: 'sk-test-000000000000', baseUrl: stub.url });
  const { body: session } = await post(base, '/api/sessions', { title: 'edited' });
  await say(base, session.id, 'hello');
  const read = async () => (await json(base, `/api/sessions/${session.id}`)).body.messages.findLast((m) => m.role === 'assistant');
  const reply = await read();
  assert.ok(reply.thinking);
  const res = await fetch(`${base}/api/sessions/${session.id}/messages/${reply.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'Other words' }) });
  assert.equal(res.status, 200);
  assert.equal((await read()).thinking, undefined);
});
