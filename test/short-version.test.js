/** A small model reads a short version of an earlier chat; a large model gets all of it again, and nothing is stored. Invented chats. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';
import { shrinkConversation } from '../src/server/chat.js';

const j = { 'content-type': 'application/json' };
const size = (conv) => conv.reduce((n, m) => n + String(m.content).length, 0);
const chat = () => [
  { role: 'system', content: `rules ${'r'.repeat(6000)}` },
  { role: 'user', content: `Plan the garden with raised beds. ${'a'.repeat(3000)}` },
  { role: 'assistant', content: `We chose cedar for the beds. ${'b'.repeat(6000)}` },
  { role: 'user', content: `Now the watering. ${'c'.repeat(3000)}` },
  { role: 'assistant', content: `Drip lines, once a day. ${'d'.repeat(6000)}` },
  { role: 'user', content: 'What wood did we pick?' },
];

test('what does not fit becomes a short version: requests and answers in order, the latest message whole, inside the budget', () => {
  const conv = chat(); let told = 0;
  shrinkConversation(conv, 16_000, { dropOldest: true, onShort: () => { told += 1; } });
  const short = conv.find((m) => /^\(Short version/.test(m.content));
  assert.equal(short?.role, 'user');
  assert.match(short.content, /Plan the garden with raised beds/);
  assert.match(short.content, /We chose cedar/);
  assert.equal(conv.at(-1).content, 'What wood did we pick?');
  assert.ok(size(conv) <= 16_000, String(size(conv)));
  assert.equal(told, 1);
  const before = short.content;
  shrinkConversation(conv, 9_000, { dropOldest: true });
  const again = conv.filter((m) => /^\(Short version/.test(m.content));
  assert.equal(again.length, 1, 'one short version, carried on when more is dropped');
  assert.match(again[0].content, /Plan the garden/, before.slice(0, 80));
});

test('a last message that is alone too long is kept whole and nothing is made up', () => {
  const conv = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'x'.repeat(40_000) }];
  shrinkConversation(conv, 16_000, { dropOldest: true });
  assert.equal(conv.length, 2);
});

for (const incognito of [false, true]) test(`switching to a small model sends the short version, stores no summary, and the large model gets it all again${incognito ? ' (private chat)' : ''}`, { timeout: 30000 }, async (t) => {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"big","context_length":200000},{"id":"small","context_length":8192}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      seen.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Answer ${seen.length}. ${'z'.repeat(5000)}` } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, discover: async () => [{ id: 'big', displayName: 'big', contextLength: 200000 }, { id: 'small', displayName: 'small', contextLength: 8192 }] });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all', instructions: 'i'.repeat(6000) }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'x', providerId: 'openai', model: 'big', incognito });
  const say = async (model, content) => (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model }) })).text();
  for (let i = 0; i < 5; i += 1) await say('big', `Question ${i} about the garden. ${'q'.repeat(1500)}`);
  const asked = seen.length;
  const text = await say('small', 'What was the first question?');
  assert.deepEqual(seen.slice(asked).map((b) => b.model), ['small'], 'no other model is asked to summarise');
  const sent = seen.at(-1).messages.map((m) => String(m.content)).join('\n');
  const roles = seen.at(-1).messages.map((m) => m.role);
  assert.ok(!roles.some((r, i) => r === 'user' && roles[i + 1] === 'user'), 'never two user messages in a row');
  assert.match(sent, /Short version of the earlier chat/);
  assert.match(sent, /Question 0 about the garden/);
  assert.match(text, /reads a short version of the earlier chat/);
  const kept = (await (await fetch(`${base}/api/sessions/${s.id}`)).json()).messages;
  assert.equal(kept.some((m) => m.kind === 'summary'), false, 'nothing that hides the older turns is stored');
  await say('big', 'And again?');
  const full = seen.at(-1).messages.map((m) => String(m.content)).join('\n');
  assert.doesNotMatch(full, /Short version/);
  assert.ok(full.includes(`Question 0 about the garden. ${'q'.repeat(1500)}`));
});

test('a large window that reports its size is still compacted when it fills; no short version', { timeout: 30000 }, async (t) => {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      seen.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Answer. ${'z'.repeat(9000)}` } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, discover: async () => [{ id: 'wide', displayName: 'wide', contextLength: 20000 }] });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'x', providerId: 'openai', model: 'wide' });
  for (let i = 0; i < 8; i += 1) await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: `Question ${i}. ${'q'.repeat(3000)}`, providerId: 'openai', model: 'wide' }) })).text();
  const kept = (await (await fetch(`${base}/api/sessions/${s.id}`)).json()).messages;
  assert.equal(kept.some((m) => m.kind === 'summary'), true);
  assert.equal(seen.some((b) => b.messages.some((m) => String(m.content).startsWith('(Short version'))), false);
});
