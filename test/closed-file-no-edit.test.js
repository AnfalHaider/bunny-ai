import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startApp, post } from './helpers.js';

/**
 * A file the person's rules close for reading cannot be changed by the model either: edit, multi-edit, append and overwrite are refused
 * with "Bunny may not read this file, so it cannot edit it". A new file may still be written. Twin: the same calls without the rule work.
 * Invented folders and a scripted model only.
 */

const j = { 'content-type': 'application/json' };
const ORIGINAL = 'LINE-ONE\nLINE-TWO\nNOTE=hello\n';
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;

async function setup(t) {
  const { base } = await startApp(t, { fake: false });
  let call = null;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw); const done = body.messages.some((m) => m.role === 'tool'); res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!done && call) res.end(sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: call.name, arguments: JSON.stringify(call.args) } }] }) + 'data: [DONE]\n\n');
      else res.end(sse({ content: 'done' }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const rules = (list) => fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: list }) });
  const ask = async (name, args, content = ORIGINAL) => {
    const dir = await mkdtemp(join(tmpdir(), 'bunny-closed-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    await writeFile(join(dir, 'notes.txt'), content);
    call = { name, args };
    const { body: s } = await post(base, '/api/sessions', { title: 'closed', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
    let text = '';
    for (let i = 0; i < 2; i++) text = await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) })).text();
    return { dir, text };
  };
  return { rules, ask };
}

const CLOSED = [{ kind: 'path', effect: 'deny', pattern: 'notes.txt', ops: 'reads' }];
const CHANGES = [
  ['edit_file', { path: 'notes.txt', old_text: 'NOTE=hello', new_text: 'NOTE=bye' }],
  ['multi_edit', { path: 'notes.txt', edits: [{ old_text: 'NOTE=hello', new_text: 'NOTE=bye' }] }],
  ['append_file', { path: 'notes.txt', text: 'ADDED' }],
  ['write_file', { path: 'notes.txt', content: 'REPLACED\n' }],
];

test('a file closed for reading is not changed by edit_file, multi_edit, append_file or an overwrite, and the answer says why; its text is not in the answer', async (t) => {
  const { rules, ask } = await setup(t);
  assert.equal((await rules(CLOSED)).status, 200);
  for (const [name, args] of CHANGES) {
    const { dir, text } = await ask(name, args);
    assert.equal(await readFile(join(dir, 'notes.txt'), 'utf8'), ORIGINAL, `${name} changed a file that is closed for reading`);
    assert.match(text, /Bunny may not read this file, so it cannot edit it/, `${name}: ${text.slice(0, 300)}`);
    assert.doesNotMatch(text, /LINE-TWO/, `${name} showed a line of the closed file`);
  }
});

test('a NEW file may still be written while another file is closed for reading', async (t) => {
  const { rules, ask } = await setup(t);
  await rules(CLOSED);
  const { dir } = await ask('write_file', { path: 'fresh.txt', content: 'NEW\n' });
  assert.match(await readFile(join(dir, 'fresh.txt'), 'utf8'), /^NEW/);
  assert.equal(await readFile(join(dir, 'notes.txt'), 'utf8'), ORIGINAL);
});

test('twin: without the rule the same edit, multi-edit and append change the file', async (t) => {
  const { rules, ask } = await setup(t);
  await rules([]);
  for (const [name, args] of CHANGES.slice(0, 3)) {
    const { dir } = await ask(name, args);
    assert.notEqual(await readFile(join(dir, 'notes.txt'), 'utf8'), ORIGINAL, `${name} did not change an ordinary file`);
  }
});

test('the closest-lines hint appears for an ordinary file and is closed for a file that may not be read', async (t) => {
  const { rules, ask } = await setup(t);
  const body = 'The meeting starts at nine on Monday morning\nBring the printed agenda and a pen\nLunch is served in the garden room\n';
  const miss = { path: 'notes.txt', old_text: 'The meeting starts at nine on Tuesday morning', new_text: 'x' }; // one word changed
  await rules([]);
  const open = await ask('edit_file', miss, body);
  assert.match(open.text, /The closest lines in the file are/, 'without the rule the answer should show the closest lines: ' + open.text.slice(0, 300));
  await rules(CLOSED);
  const closed = await ask('edit_file', miss, body);
  assert.doesNotMatch(closed.text, /The closest lines in the file are/, 'the hint was shown for a file that may not be read');
  assert.doesNotMatch(closed.text, /Monday morning|printed agenda|garden room/, 'a line of the closed file was shown');
  assert.equal(await readFile(join(closed.dir, 'notes.txt'), 'utf8'), body);
});

test('a helper (run_subagent) is refused a file closed for reading, like the main chat; twin: without the rule the helper reads it', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const SECRET = 'HELPER-CAN-SEE-THIS-LINE';
  // a model that does what a message says ("call tool {json}") and then repeats the tool's answer, so a leak shows in the reports
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw); const msgs = body.messages; const lastTool = [...msgs].reverse().find((m) => m.role === 'tool');
      const lastUser = [...msgs].reverse().find((m) => m.role === 'user'); const text = typeof lastUser?.content === 'string' ? lastUser.content : JSON.stringify(lastUser?.content ?? '');
      const m = /call (\w+) (\{[\s\S]*\})/.exec(text); res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!lastTool && m) res.end(sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: m[1], arguments: m[2] } }] }) + 'data: [DONE]\n\n');
      else res.end(sse({ content: 'TOOL ANSWER: ' + String(typeof lastTool?.content === 'string' ? lastTool.content : JSON.stringify(lastTool?.content ?? '')).slice(0, 400) }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const rules = (list) => fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: list }) });
  const viaHelper = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bunny-helper-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    await writeFile(join(dir, 'notes.txt'), SECRET + '\nsecond line\n');
    const idsOf = async () => { const l = await (await fetch(`${base}/api/sessions`)).json().catch(() => []); return new Set((Array.isArray(l) ? l : l?.sessions ?? []).map((x) => x.id)); };
    const had = await idsOf();
    const { body: s } = await post(base, '/api/sessions', { title: 'helper', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
    const task = 'call read_file {"path":"notes.txt"}';
    const content = 'call run_subagent ' + JSON.stringify({ title: 'reader', task });
    const stream = await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) })).text();
    let kids = ''; for (const id of await idsOf()) if (!had.has(id)) kids += JSON.stringify(await (await fetch(`${base}/api/sessions/${id}`)).json().catch(() => ({})));
    return { stream, kids };
  };
  await rules([]);
  const twin = await viaHelper();
  assert.ok(twin.stream.includes(SECRET), 'twin: without the rule the helper should read the file: ' + twin.stream.slice(0, 400));
  await rules(CLOSED);
  const closed = await viaHelper();
  assert.ok(!closed.stream.includes(SECRET), 'the helper read a file that is closed for reading (reply)');
  assert.ok(!closed.kids.includes(SECRET), 'the helper read a file that is closed for reading (its chat)');
});

test('a file under an Ask read rule is not changed until the card is answered', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (JSON.parse(raw).messages.some((m) => m.role === 'tool')) res.end(sse({ content: 'done' }) + 'data: [DONE]\n\n');
      else res.end(sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'notes.txt', old_text: 'NOTE=hello', new_text: 'NOTE=bye' }) } }] }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: [{ kind: 'path', effect: 'ask', pattern: 'notes.txt', ops: 'reads' }] }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-asked-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'notes.txt'), ORIGINAL);
  const { body: s } = await post(base, '/api/sessions', { title: 'asked', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  const stop = new AbortController();
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, signal: stop.signal, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const reader = res.body.getReader(); let text = '';
  while (!/event: (permission|done)\n/.test(text)) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
  stop.abort();
  assert.match(text, /event: permission/);
  assert.equal(await readFile(join(dir, 'notes.txt'), 'utf8'), ORIGINAL);
});

test('a closed file that is not UTF-8 gets the read-rule words, not the UTF-8 words', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (JSON.parse(raw).messages.some((m) => m.role === 'tool')) res.end(sse({ content: 'done' }) + 'data: [DONE]\n\n');
      else res.end(sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'notes.txt', old_text: 'NOTE=hello', new_text: 'NOTE=bye' }) } }] }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: [{ kind: 'path', effect: 'deny', pattern: 'notes.txt', ops: 'reads' }] }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-asked-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'notes.txt'), Buffer.from([0x4e, 0x4f, 0x54, 0x45, 0x3d, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0xe9]));
  const { body: s } = await post(base, '/api/sessions', { title: 'asked', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  const stop = new AbortController();
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, signal: stop.signal, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const reader = res.body.getReader(); let text = '';
  while (!/event: done\n/.test(text)) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
  stop.abort();
  assert.match(text, /Bunny may not read this file/);
  assert.doesNotMatch(text, /UTF-8/);
});
