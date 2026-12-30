/** Files that change what other programs do are asked about in every mode, and refused when nobody is there to ask. Invented folders and a scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createWorkspace } from '../src/server/workspace.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { isProtectedProjectPath } from '../src/server/permissionRules.js';

test('which paths are protected', () => {
  for (const p of ['.env', '.env.local', 'app/.ENV', '.ssh/k', 'a/.aws/credentials', '.envrc', 'sub/.npmrc', '.claude/settings.json', '.agents/x', '.codex/y', '.vscode/tasks.json', 'sub\\.vscode\\launch.json', '.claude./x', '.env ']) assert.equal(isProtectedProjectPath(p), true, p);
  for (const p of ['env', '.environment', 'notes.env.md', '.vscode/settings.json', 'tasks.json', 'claude/x', 'src/envrc-notes']) assert.equal(isProtectedProjectPath(p), false, p);
});

const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\ndata: [DONE]\n\n`;

async function world(t, rules = []) {
  const { base } = await startApp(t, { fake: false });
  let call = null;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(JSON.parse(raw).messages.some((m) => m.role === 'tool') ? sse({ content: 'done' }) : sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: call.name, arguments: JSON.stringify(call.args) } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: rules }) });
  return async (path, { scheduled = false, incognito = false } = {}) => {
    const dir = await mkdtemp(join(tmpdir(), 'bunny-prot-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    call = { name: 'write_file', args: { path, content: 'x' } };
    const { body: s } = await post(base, '/api/sessions', { title: 'p', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto', incognito });
    const stop = new AbortController();
    const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, signal: stop.signal, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code', ...(scheduled ? { scheduledTask: 'invented task' } : {}) }) });
    const reader = res.body.getReader(); let text = '';
    while (!/event: (permission|done)\n/.test(text)) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
    stop.abort();
    return { asked: /event: permission\n/.test(text), written: await access(join(dir, path)).then(() => true, () => false), text };
  };
}

test('in Auto, and in a private chat, a protected file raises a card; an ordinary file does not', async (t) => {
  const run = await world(t);
  for (const opts of [{}, { incognito: true }]) {
    for (const path of ['.env', '.claude/settings.json', '.vscode/tasks.json']) {
      const r = await run(path, opts);
      assert.equal(r.asked, true, `${path}: ${r.text.slice(0, 300)}`);
      assert.equal(r.written, false, path);
      assert.doesNotMatch(r.text, /for this chat/i, 'no lasting allowance is offered');
    }
  }
  assert.equal((await run('notes.md')).written, true);
});

test('a scheduled run is refused with words and writes nothing', async (t) => {
  const run = await world(t);
  for (const path of ['.env', '.ssh/k', '.claude/settings.json']) {
    const r = await run(path, { scheduled: true });
    assert.equal(r.written, false, path);
    assert.match(r.text, /This file can change what other programs do on this PC, so Bunny asks before changing it, and nobody is here to ask\./, path);
  }
});

test('an Allow rule the person wrote for that name lets it through; a broad one does not', async (t) => {
  const named = await world(t, [{ kind: 'path', effect: 'allow', pattern: '.env', ops: 'writes' }]);
  assert.equal((await named('.env')).written, true);
  const broad = await world(t, [{ kind: 'path', effect: 'allow', pattern: '**', ops: 'writes' }]);
  assert.equal((await broad('.env')).asked, true);
});

async function scripted(t, decide) {
  const { base } = await startApp(t, { fake: false });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const call = decide(JSON.parse(raw).messages);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(call ? sse({ tool_calls: [{ index: 0, id: `c${Math.random().toString(36).slice(2, 8)}`, function: { name: call[0], arguments: JSON.stringify(call[1]) } }] }) : sse({ content: 'done' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-prot2-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const { body: s } = await post(base, '/api/sessions', { title: 'p', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  return { base, dir, id: s.id, res };
}

test('allowing one change does not cover the next: the second card is raised, and offers nothing lasting', async (t) => {
  const w = await scripted(t, (messages) => { const n = messages.filter((m) => m.role === 'tool').length; return n < 2 ? ['write_file', { path: '.env', content: `v${n}` }] : null; });
  const reader = w.res.body.getReader(); let text = ''; let answered = 0;
  const cards = () => [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value);
    while (cards().length > answered) {
      const card = cards()[answered]; answered += 1;
      assert.equal(card.choices, undefined);
      assert.equal(card.kind ?? null, null, 'no "for this chat"');
      await post(w.base, `/api/sessions/${w.id}/permission/${card.id}`, { allowed: answered === 1 });
    }
  }
  assert.equal(answered, 2);
  assert.equal(await readFile(join(w.dir, '.env'), 'utf8'), 'v0');
});

test('a helper cannot write a protected file without a person', async (t) => {
  const w = await scripted(t, (messages) => {
    const first = String(messages.find((m) => m.role === 'user')?.content ?? '');
    if (messages.some((m) => m.role === 'tool')) return null;
    return first.includes('HELPERTASK') ? ['write_file', { path: '.env', content: 'x' }] : ['run_subagent', { title: 'h', task: 'HELPERTASK' }];
  });
  const reader = w.res.body.getReader(); let text = '';
  while (!/event: (permission|done)\n/.test(text)) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
  await reader.cancel();
  await assert.rejects(access(join(w.dir, '.env')));
});

test('an 8.3 short spelling of a protected folder is asked about like the long one', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-short-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await mkdir(join(dir, '.claude'));
  const short = ['CLAUDE~1', 'CLAUDE~2'].find((n) => existsSync(join(dir, n)));
  if (!short) { t.skip('this drive makes no 8.3 names'); return; }
  assert.equal(isProtectedProjectPath(await createWorkspace(dir).canon(`${short}/settings.json`)), true);
});
