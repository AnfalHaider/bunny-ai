/** After a reply was cut off, "continue" asks before a finished step that changes something is run again. Invented folder, scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
const ADD = ['append_file', { path: 'log.txt', text: 'once' }];
const READ = ['read_file', { path: 'log.txt' }];

/** `script` is one list per message: tool calls in order, then "fail" (the reply is cut off) or "done". */
async function world(t, script) {
  const { base } = await startApp(t, { fake: false });
  let turn = 0; let step = 0;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const next = script[turn]?.[step] ?? 'done';
      if (next === 'fail') { res.writeHead(400, j); res.end('{"error":{"message":"the line dropped"}}'); return; }
      step += 1;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(next === 'done' ? sse({ content: 'All finished.' }) : sse({ tool_calls: [{ index: 0, id: `c${turn}-${step}`, function: { name: next[0], arguments: JSON.stringify(next[1]) } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-again-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'log.txt'), 'start\n');
  const { body: s } = await post(base, '/api/sessions', { title: 'again', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  return async function say(content, { allowed = false, scheduled = false, retry = false } = {}) {
    const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code', ...(scheduled ? { scheduledTask: 'invented task' } : {}), ...(retry ? { retry: true } : {}) }) });
    const reader = res.body.getReader(); const decoder = new TextDecoder(); let text = ''; const cards = [];
    for (;;) {
      const { done, value } = await reader.read(); if (done) break; text += decoder.decode(value, { stream: true });
      const all = [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
      while (all.length > cards.length) { const card = all[cards.length]; cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed }); }
    }
    turn += 1; step = 0;
    return { cards, log: await readFile(join(dir, 'log.txt'), 'utf8') };
  };
}
const times = (log) => log.split('once').length - 1;

test('a finished change is asked about before it runs again, and No leaves it alone', async (t) => {
  const say = await world(t, [[ADD, 'fail'], [ADD, READ]]);
  assert.equal(times((await say('Add the word to the log.')).log), 1);
  const again = await say('continue');
  assert.equal(again.cards.length, 1, 'one card, none for reading');
  assert.match(again.cards[0].detail, /already finished/);
  assert.equal(times(again.log), 1);
});

test('Yes runs it again', async (t) => {
  const say = await world(t, [[ADD, 'fail'], [ADD]]);
  await say('Add the word to the log.');
  assert.equal(times((await say('Continue.', { allowed: true })).log), 2);
});

test('no card after a reply that finished, or for another message', async (t) => {
  const done = await world(t, [[ADD], [ADD]]);
  await done('Add the word to the log.');
  assert.equal((await done('continue')).cards.length, 0);
  const other = await world(t, [[ADD, 'fail'], [ADD]]);
  await other('Add the word to the log.');
  assert.equal((await other('Now add it a second time.')).cards.length, 0);
});

test('a second continue still knows what finished before the first', async (t) => {
  const say = await world(t, [[ADD, 'fail'], ['fail'], [ADD]]);
  await say('Add the word to the log.');
  await say('continue');
  assert.equal((await say('continue')).cards.length, 1);
});

test('Retry after a cut-off reply asks as well', async (t) => {
  const say = await world(t, [[ADD, 'fail'], [ADD]]);
  await say('Add the word to the log.');
  const again = await say('Add the word to the log.', { retry: true });
  assert.equal(again.cards.length, 1);
  assert.equal(times(again.log), 1);
});
