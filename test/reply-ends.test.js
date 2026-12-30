/** What happens to a chat when its reply ends early: the window closes, the model fails, or saving fails. Invented data only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post, json } from './helpers.js';

const jsonH = { 'content-type': 'application/json' };
const chunk = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
const call = (name, args) => chunk({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] }) + 'data: [DONE]\n\n';
const answer = (text) => `${chunk({ content: text })}data: [DONE]\n\n`;

/** A stand-in model. `turn(n, res)` writes the n-th request's stream; `gone[n - 1]` resolves when Bunny drops that request. */
async function world(t, turn) {
  const gone = [];
  let n = 0;
  const provider = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, jsonH); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      n += 1;
      gone.push(new Promise((r) => res.once('close', r)));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      turn(n, res, JSON.parse(raw));
    });
  });
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { provider.closeAllConnections?.(); provider.close(r); }));
  const { base, app } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${provider.address().port}/v1` });
  return { base, app, gone, requests: () => n };
}

/** Sends a message and reads the reply until `until` appears. Returns what was read and a close() that drops the connection, as the window does. */
async function send(base, id, until, content = 'do it') {
  const stop = new AbortController();
  const res = await fetch(`${base}/api/sessions/${id}/messages`, { method: 'POST', headers: jsonH, signal: stop.signal, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o' }) });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  let text = '';
  while (!until.test(text)) {
    const { done, value } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  return { text, close: () => stop.abort(), card: (kind) => JSON.parse(new RegExp(`event: ${kind}\\ndata: (.*)\\n`).exec(text)[1]) };
}

async function until(check, what) {
  for (let i = 0; i < 100; i += 1) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail(`did not happen: ${what}`);
}
const chat = async (base, id) => (await json(base, `/api/sessions/${id}`)).body;
const status = async (base, id) => (await json(base, '/api/sessions')).body.find((s) => s.id === id)?.replyStatus;
const running = async (base, id) => (await post(base, `/api/sessions/${id}/stop`)).body.stopped;

async function folderChat(t, base) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bunny-ends-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  await post(base, '/api/folder/check', { folder: root });
  const { body } = await post(base, '/api/sessions', { title: 'folder', workMode: 'code', folder: root, permissionMode: 'ask' });
  return { id: body.id, root };
}

test('the window closes mid-words: what arrived is saved as partial, the model is let go and the chat is free', async (t) => {
  const { base, gone } = await world(t, (_n, res) => res.write(chunk({ content: 'Half an answer' })));
  const { body: s } = await post(base, '/api/sessions', { title: 'words' });
  const reply = await send(base, s.id, /Half an answer/);
  assert.equal(await status(base, s.id), 'working');
  reply.close();
  await gone[0];
  await until(async () => (await chat(base, s.id)).messages.at(-1).kind === 'partial', 'the partial is saved');
  assert.equal((await chat(base, s.id)).messages.at(-1).content, 'Half an answer');
  assert.equal(await status(base, s.id), undefined);
  assert.equal(await running(base, s.id), false);
});

test('the window closes while a permission card waits: nothing runs and the card is gone', async (t) => {
  const { base } = await world(t, (n, res) => res.end(n === 1 ? call('write_file', { path: 'new.txt', content: 'hello' }) : answer('done')));
  const { id, root } = await folderChat(t, base);
  const reply = await send(base, id, /event: permission\ndata: .*\n/);
  const card = reply.card('permission');
  assert.equal(await status(base, id), 'needs-you');
  reply.close();
  await until(async () => (await status(base, id)) === undefined, 'the chat is free');
  assert.equal((await post(base, `/api/sessions/${id}/permission/${card.id}`, { allowed: true })).status, 404);
  assert.equal(existsSync(join(root, 'new.txt')), false);
});

test('the window closes while a question card waits: it counts as unanswered and the model is not asked again', async (t) => {
  const { base, requests } = await world(t, (n, res) => res.end(n === 1 ? call('ask_user', { question: 'Which one?', options: ['A', 'B'] }) : answer('done')));
  const { id } = await folderChat(t, base);
  const reply = await send(base, id, /event: question\ndata: .*\n/);
  const card = reply.card('question');
  reply.close();
  await until(async () => (await status(base, id)) === undefined, 'the chat is free');
  assert.equal((await post(base, `/api/sessions/${id}/question/${card.id}`, { choice: 'A' })).status, 404);
  assert.equal(await running(base, id), false);
  assert.equal(requests(), 1);
});

test('the model fails mid-reply: the chat ends as failed, is free, and takes the next message', async (t) => {
  const { base } = await world(t, (n, res) => {
    if (n > 1) return res.end(answer('Fine now'));
    res.write(chunk({ content: 'Half' }));
    return setTimeout(() => res.destroy(), 100);
  });
  const { body: s } = await post(base, '/api/sessions', { title: 'fails' });
  const reply = await send(base, s.id, /event: error\n/);
  assert.match(reply.text, /event: error/);
  await until(async () => (await running(base, s.id)) === false, 'the chat is free');
  assert.equal(await status(base, s.id), 'failed');
  assert.match((await send(base, s.id, /event: done\n/)).text, /Fine now/);
});

test('saving the reply throws: the person gets an error and the chat is free', async (t) => {
  const { base, app } = await world(t, (_n, res) => res.end(answer('All of it')));
  const { body: s } = await post(base, '/api/sessions', { title: 'throws' });
  const real = app.sessions.append;
  app.sessions.append = async (chatId, message) => { if (message.role === 'assistant') throw new Error('disk'); return real(chatId, message); };
  const reply = await send(base, s.id, /event: (error|done)\n/);
  app.sessions.append = real;
  assert.match(reply.text, /event: error/);
  await until(async () => (await running(base, s.id)) === false, 'the chat is free');
  assert.equal(await status(base, s.id), 'failed');
});
