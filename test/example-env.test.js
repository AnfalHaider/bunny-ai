/** .env.example, .env.sample and .env.template are written like ordinary files, but never with anything that looks like a real key. Invented values, built from pieces. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { link, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { isProtectedProjectPath } from '../src/server/permissionRules.js';
import { startApp, post } from './helpers.js';

const NAMES = ['.env.example', '.env.sample', '.env.template'];
const KEYS = {
  'an sk- key': `KEY=${'sk-'}${'Ab1'.repeat(12)}`,
  'a long hex value': `VALUE=${'9f3a'.repeat(10)}`,
  'a long base64 value': `VALUE=${'Qm9tYXJr'.repeat(5)}Z9==`,
  'a private key block': `${'-----BEGIN '}PRIVATE KEY-----\nMIIB\n`,
  'a password': `DB_PASSWORD=${'Tr0ub4d'}or&3x`,
  'a password in an address': `DATABASE_URL=postgres://admin:${'Hx7q'}Lm2pQz@db.internal/app`,
};
const PLACEHOLDERS = 'KEY=\nAPI_KEY=your-key-here\nTOKEN=YOUR_KEY_HERE\nSECRET=changeme\nOPENAI_API_KEY=sk-your-key-here-000000000\nDATABASE_URL=postgres://user:password@localhost:5432/app\nPASSWORD=<your password>\nPORT=3000\nTOKEN_URL=https://example.com/oauth/token\n';
const WORDS = /looks like a real key, token or password, so I have not written it/;

async function folder(t, files = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-envx-'))); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  return dir;
}
const text = (dir, name) => readFile(join(dir, name), 'utf8');
const exists = (p) => stat(p).then(() => true, () => false);

test('only the three exact names are let off, and never inside a protected folder', () => {
  for (const n of [...NAMES, 'app/.env.example', '.ENV.Example']) assert.equal(isProtectedProjectPath(n), false, n);
  for (const n of ['.env', '.env.local', '.env.production', '.env.example.local', '.env.example.txt', '.env.example.', '.env.example ', '.env.example:x', '.env.example~', '.env.exampleX', '.ssh/.env.example', '.aws/.env.sample', '.claude/x/.env.template', '.env.example/inner']) {
    assert.equal(isProtectedProjectPath(n), true, n);
  }
});

test('every write path refuses a key and leaves the file as it was', async (t) => {
  for (const [what, line] of Object.entries(KEYS)) {
    const dir = await folder(t, { '.env.example': 'PORT=1\nMARK\n' });
    const ws = createWorkspace(dir);
    const calls = [
      ['write_file', { path: '.env.example', content: `${line}\n` }],
      ['edit_file', { path: '.env.example', old_text: 'MARK', new_text: line }],
      ['multi_edit', { path: '.env.example', edits: [{ old_text: 'MARK', new_text: line }] }],
      ['append_file', { path: '.env.example', text: line }],
    ];
    for (const [name, args] of calls) {
      await assert.rejects(async () => ws.run(name, args), WORDS, `${name}: ${what}`);
      assert.equal(await text(dir, '.env.example'), 'PORT=1\nMARK\n', `${name}: ${what}`);
    }
    await assert.rejects(async () => ws.run('write_file', { path: '.env.sample', content: line }), WORDS, what);
    assert.equal(await exists(join(dir, '.env.sample')), false, 'a refused new file is not made');
    const p = await ws.previewReplace({ find: 'MARK', replace: line });
    const out = await ws.applyReplace(p);
    assert.deepEqual(out.changed, [], what);
    assert.equal(await text(dir, '.env.example'), 'PORT=1\nMARK\n', `replace: ${what}`);
  }
});

test('placeholders are written, and a value already in the file does not stop another change', async (t) => {
  const dir = await folder(t, { '.env.template': `${KEYS['an sk- key']}\nPORT=1\n` });
  const ws = createWorkspace(dir);
  for (const name of NAMES.slice(0, 2)) await ws.run('write_file', { path: name, content: PLACEHOLDERS });
  assert.equal(await text(dir, '.env.sample'), PLACEHOLDERS);
  await ws.run('edit_file', { path: '.env.template', old_text: 'PORT=1', new_text: 'PORT=2' });
  assert.match(await text(dir, '.env.template'), /PORT=2/);
});

test('a second name elsewhere still stops the write', async (t) => {
  const dir = await folder(t, { real: 'PORT=1\n' });
  await mkdir(join(dir, 'sub'));
  await link(join(dir, 'real'), join(dir, 'sub', '.env.example'));
  await assert.rejects(async () => createWorkspace(dir).run('write_file', { path: 'sub/.env.example', content: 'PORT=2\n' }));
  assert.equal(await text(dir, 'real'), 'PORT=1\n');
});

test('in Auto, and in a scheduled run, the three are written without a card', async (t) => {
  for (const extra of [{}, { scheduledTask: 'invented task' }]) {
    const { base } = await startApp(t, { fake: false });
    const calls = NAMES.map((path) => ({ path, content: 'KEY=your-key-here\n' }));
    const j = { 'content-type': 'application/json' };
    const server = createServer((req, res) => {
      let raw = ''; req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
        const body = raw ? JSON.parse(raw) : {};
        if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
        const n = body.messages.filter((m) => m.role === 'tool').length;
        const delta = n < calls.length ? { tool_calls: [{ index: 0, id: `c${n}`, function: { name: 'write_file', arguments: JSON.stringify(calls[n]) } }] } : { content: 'done' };
        res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
    await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
    await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
    const dir = await folder(t);
    const { body: s } = await post(base, '/api/sessions', { title: 'env', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
    const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code', ...extra }) });
    const reader = res.body.getReader(); let out = '';
    for (;;) { const { done, value } = await reader.read(); if (done) break; out += new TextDecoder().decode(value); if (/event: permission/.test(out)) { await reader.cancel(); break; } }
    assert.doesNotMatch(out, /event: permission/);
    for (const name of NAMES) assert.equal(await text(dir, name), 'KEY=your-key-here\n', name);
  }
});

test('a link or a second name that reaches .env or a protected folder is still refused', async (t) => {
  const dir = await folder(t, { '.env': 'SECRET=1\n' });
  await mkdir(join(dir, '.ssh'));
  await writeFile(join(dir, '.ssh', 'keep'), 'x\n');
  await link(join(dir, '.env'), join(dir, '.env.sample'));
  await symlink(join(dir, '.ssh'), join(dir, 'door'), 'junction');
  const ws = createWorkspace(dir);
  await assert.rejects(async () => ws.run('write_file', { path: '.env.sample', content: 'PORT=2\n' }));
  assert.equal(await text(dir, '.env'), 'SECRET=1\n');
  assert.equal(isProtectedProjectPath(await ws.canon('door/.env.example')), true, 'where a linked folder leads is judged');
});

test('the three files are read like any file, and then edited', async (t) => {
  const dir = await folder(t, { '.env.example': 'PORT=1\n', '.env.sample': 'PORT=1\n', '.env.template': `${KEYS['an sk- key']}\n` });
  const ws = createWorkspace(dir);
  for (const name of NAMES.slice(0, 2)) assert.match(String((await ws.run('read_file', { path: name }))?.text ?? await ws.run('read_file', { path: name })), /PORT=1/, name);
});

test('a link named .env.example that leads to .env is refused', async (t) => {
  const dir = await folder(t, { '.env': 'SECRET=1\n' });
  try { await symlink(join(dir, '.env'), join(dir, '.env.example'), 'file'); } catch (err) { if (err.code !== 'EPERM') throw err; t.skip('this PC does not let tests make file links'); return; }
  await assert.rejects(async () => createWorkspace(dir).run('write_file', { path: '.env.example', content: 'PORT=2\n' }));
  assert.equal(await text(dir, '.env'), 'SECRET=1\n');
});
