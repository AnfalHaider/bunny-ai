/** Every way a reply can end without words leaves one saved line. Invented folder, scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const clear = { recursive: true, force: true, maxRetries: 20, retryDelay: 200 };
const read = ['read_file', { path: 'a.txt' }];

/** `script(round, request)` gives: a tool call, words, 'hang' (never answers), 'cut' (the stream closes with nothing) or 'busy'. */
async function world(t, script) {
  const started = await startApp(t, { fake: false });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-endings-')); t.after(() => rm(dir, clear));
  await writeFile(join(dir, 'a.txt'), 'hello');
  const asked = []; let waiting = () => {};
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      asked.push(body);
      const next = script(body.messages.filter((m) => m.role === 'tool').length, body);
      if (next === 'hang') { waiting(); return; }
      if (next === 'busy') { res.writeHead(503, j); res.end('{"error":{"message":"busy"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (next === 'cut') { res.end(); return; }
      const delta = typeof next === 'string' ? { content: next } : { tool_calls: [{ index: 0, id: `c${asked.length}`, function: { name: next[0], arguments: JSON.stringify(next[1]) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = started;
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: chat } = await post(base, '/api/sessions', { title: 'x', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir });
  const url = `${base}/api/sessions/${chat.id}`;
  const kept = async () => (await (await fetch(url)).json()).messages;
  const send = (signal) => fetch(`${url}/messages`, { method: 'POST', headers: j, signal, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) }).then((r) => r.text());
  /** Send, and press Stop (close the request) once the model is being waited for. */
  const stopWhileWaiting = async () => {
    const stop = new AbortController();
    const hung = new Promise((r) => { waiting = r; });
    const done = send(stop.signal).catch(() => {});
    await hung; stop.abort(); await done;
    for (let i = 0; i < 50 && !(await kept()).some((m) => m.kind === 'error'); i += 1) await new Promise((r) => setTimeout(r, 100));
  };
  return { send, stopWhileWaiting, kept, asked };
}

test('stopped or closed before any word: one saved line says so', { timeout: 30000 }, async (t) => {
  const w = await world(t, () => 'hang');
  await w.stopWhileWaiting();
  const last = (await w.kept()).at(-1);
  assert.deepEqual([last.kind, last.stopped], ['error', true]);
  assert.match(last.content, /before the model wrote anything.*Send your message again/);
});

test('stopped or closed after steps, before closing words: one saved line counts the steps', { timeout: 30000 }, async (t) => {
  const w = await world(t, (n) => (n === 0 ? read : 'hang'));
  await w.stopWhileWaiting();
  const messages = await w.kept();
  assert.equal(messages.filter((m) => m.kind === 'error').length, 1);
  assert.match(messages.at(-1).content, /after 1 step, before any closing words.*continue/);
});

for (const [name, script] of [
  ['an empty answer after steps', (n) => (n === 0 ? read : '')],
  ['a cut stream after steps', (n) => (n === 0 ? read : 'cut')],
  ['a busy provider after steps', (n) => (n === 0 ? read : 'busy')],
  ['no answer at all', () => ''],
  ['a cut stream with nothing', () => 'cut'],
]) {
  test(`${name}: the chat ends on a saved line with words`, { timeout: 60000 }, async (t) => {
    const w = await world(t, script);
    await w.send();
    if (name === 'an empty answer after steps') assert.equal(w.asked.length, 3, 'asked once more for the closing words');
    const last = (await w.kept()).at(-1);
    assert.equal(last.role, 'assistant');
    assert.ok(last.content.trim().length > 20, JSON.stringify(last));
    assert.notEqual(last.kind, 'tool_call');
  });
}
