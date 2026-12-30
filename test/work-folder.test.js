// Which folders a chat may work in. Every folder here is invented inside a temp folder and passed in as the system's folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, stat, symlink } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { REFUSED_FOLDER, UNREACHABLE_FOLDER, isWholeDrive, judgeFolder, refusal, refusedSpelling, workRoots } from '../src/server/workFolder.js';
import { execFileSync } from 'node:child_process';
import { checkFolder as onDisk } from '../src/server/workspace.js';
import { startApp, post } from './helpers.js';

const temp = async (t) => { const d = await mkdtemp(join(tmpdir(), 'bunny-work-')); t.after(() => rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return d; };

async function world(t) {
  const at = await temp(t);
  const p = (...parts) => join(at, ...parts);
  for (const d of [['top', 'windows', 'sys'], ['pf', 'app'], ['users', 'me', 'Documents', 'site'], ['users', 'other', 'x'], ['users', 'public'], ['data', 'chats'], ['data', 'worktrees', 'c1'], ['edata', 'x'], ['work']]) await mkdir(p(...d), { recursive: true });
  const roots = { own: [p('data'), p('edata')], held: [p('top', 'windows'), p('pf'), p('users', 'me')], profiles: p('users') };
  return { at, p, roots };
}

test('the rule: a folder that is or holds one of them is refused; ordinary folders are not', async (t) => {
  const { at, p, roots } = await world(t);
  for (const bad of [at, p('top'), p('top', 'windows'), p('pf'), p('users'), p('users', 'me'), p('users', 'other'), p('data'), p('data', 'chats'), p('data', 'worktrees'), p('edata'), p('edata', 'x'), p('USERS', 'ME')]) {
    assert.equal(await refusal(bad, roots), REFUSED_FOLDER, bad);
  }
  for (const good of [p('users', 'me', 'Documents'), p('users', 'me', 'Documents', 'site'), p('work'), p('data', 'worktrees', 'c1'), p('pf', 'app'), p('top', 'windows', 'sys'), p('users', 'other', 'x')]) {
    assert.equal(await refusal(good, roots), null, good);
  }
});

test('the real path is judged: a link to a refused folder is refused', async (t) => {
  const { p, roots } = await world(t);
  await symlink(p('users', 'me'), p('work', 'link'), 'junction');
  const { realpath } = await import('node:fs/promises');
  assert.equal(await refusal(await realpath(p('work', 'link')), roots), REFUSED_FOLDER);
});

test('network and device spellings are refused by spelling, before any lookup', () => {
  for (const bad of ['\\\\host', '\\\\host\\c$', '\\\\host\\ADMIN$\\x', '\\\\?\\C:\\x', '\\\\.\\C:', '\\\\?\\UNC\\h\\s', '\\\\localhost\\Users', '\\\\127.0.0.1\\share', '//host/d$']) assert.equal(refusedSpelling(bad), true, bad);
  for (const good of ['\\\\nas\\projects', 'D:\\work', '/home/me/work']) assert.equal(refusedSpelling(good), false, good);
});

test('the folder of profiles comes from the public folder, never from the home folder', () => {
  const env = { SystemRoot: 'X:\\Windows', USERPROFILE: 'Y:\\moved\\me', PUBLIC: 'X:\\Users\\Public' };
  const roots = workRoots({ dataDir: 'd', env });
  assert.equal(roots.profiles.replace(/\//g, '\\'), 'X:\\Users');
  assert.ok(roots.held.includes('Y:\\moved\\me'));
  assert.equal(workRoots({ dataDir: 'd', env: { USERPROFILE: 'Y:\\moved\\me' } }).profiles, null);
});

test('a drive\'s top folder is known as one', () => {
  assert.equal(isWholeDrive('/'), true);
  assert.equal(isWholeDrive(tmpdir()), false);
});

test('the app: a refused folder is not accepted, a saved one is taken off and said once, a saved task is paused', async (t) => {
  const { p, roots } = await world(t);
  const dataDir = await temp(t);
  const open = { own: [], held: [], profiles: null };
  const first = await startApp(t, { dataDir, folderRules: { roots: open } });
  const { body: chat } = await post(first.base, '/api/sessions', { title: 'w', folder: p('users', 'me') });
  const { body: project } = await post(first.base, '/api/projects', { name: 'Site', folder: p('users', 'me') });
  const { body: task } = await post(first.base, '/api/schedules', { name: 'Nightly', prompt: 'look', everyMinutes: 1440, providerId: 'openai', model: 'gpt-4o', folder: p('users', 'me') });
  await new Promise((r) => { first.app.server.closeAllConnections?.(); first.app.server.close(r); });

  const { base } = await startApp(t, { dataDir, folderRules: { roots } });
  const checked = await post(base, '/api/folder/check', { folder: p('users', 'me') });
  assert.equal(checked.status, 400);
  assert.equal(checked.body.message, REFUSED_FOLDER);
  assert.equal((await post(base, '/api/sessions', { title: 'x', folder: p('users', 'me') })).status, 403);
  const get = async (path) => (await fetch(`${base}${path}`)).json();
  const opened = await get(`/api/sessions/${chat.id}`);
  assert.equal(opened.folder ?? null, null);
  await get(`/api/sessions/${chat.id}`);
  const notes = (await get(`/api/sessions/${chat.id}`)).messages.filter((m) => /folder was removed/.test(m.content));
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, 'tools-note');
  const rows = await get('/api/projects');
  assert.equal(rows.find((r) => r.id === project.id).folder ?? '', '');
  assert.match(rows.find((r) => r.id === project.id).folderRemoved, /was removed/);
  const run = await post(base, `/api/schedules/${task.id}/run`, {});
  assert.equal(run.body.code, 'schedule.folderRefused');
  const saved = (await get('/api/schedules')).find((s) => s.id === task.id);
  assert.equal(saved.enabled, false);
  assert.equal(saved.pausedReason, REFUSED_FOLDER);
  assert.equal((await get('/api/projects')).find((r) => r.id === project.id).folderRemoved, undefined);
});

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;

test('a whole drive asks before every change, also in Auto and also with a rule that allows it', async (t) => {
  const drive = await temp(t);
  const { base } = await startApp(t, { fake: false, folderRules: { roots: { own: [], held: [], profiles: null }, isDrive: (f) => f.toLowerCase().endsWith(drive.split(/[\\/]/).pop().toLowerCase()) } });
  const model = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const done = JSON.parse(raw).messages.some((m) => m.role === 'tool');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(sse(done ? { content: 'done' } : { tool_calls: [{ index: 0, id: 'c1', function: { name: 'write_file', arguments: JSON.stringify({ path: 'a.txt', content: 'x' }) } }] }));
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => { model.closeAllConnections?.(); model.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${model.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ autoJudgeEnabled: false, permissionRules: { allow: ['Edit(**)'] } }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'drive', providerId: 'openai', model: 'gpt-4o', folder: drive });
  for (const [name, value] of [['workMode', 'code'], ['permissionMode', 'auto']]) await fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'write a.txt', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const asked = []; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      if (!/^event: permission/m.test(block)) continue;
      const card = JSON.parse(/^data: (.*)$/m.exec(block)[1]); asked.push(card);
      await fetch(`${base}/api/sessions/${s.id}/permission/${card.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: false }) });
    }
  }
  assert.equal(asked.length, 1);
  assert.equal(asked[0].kind ?? null, null, 'no "for this chat" is offered');
  assert.equal(await stat(join(drive, 'a.txt')).then(() => true, () => false), false);
});

test('the real path\'s spelling is judged too, and this PC by any of its addresses', async () => {
  const roots = { own: [], held: [], profiles: null };
  const look = async () => ({ ok: true, folder: '\\\\localhost\\share' });
  assert.equal((await judgeFolder('Z:\\mapped', look, roots)).refused, true);
  assert.equal(refusedSpelling('\\\\127.8.9.10\\share'), true);
  assert.equal(refusedSpelling(`\\\\${hostname()}.local\\share`), true);
});

test('a network name is looked up: one that leads to this PC is refused', async () => {
  const roots = { own: [], held: [], profiles: null };
  const look = async (folder) => ({ ok: true, folder });
  const answers = { '127.1': '127.0.0.1', 'alias.example': '127.0.0.1', nas: '192.0.2.10', zero: '0.0.0.0' };
  const lookup = async (host) => (answers[host] ? [{ address: answers[host] }] : []);
  for (const host of ['127.1', 'alias.example', 'alias.example.', 'zero']) assert.equal((await judgeFolder(`\\\\${host}\\share`, look, roots, lookup)).refused, true, host);
  assert.equal((await judgeFolder('\\\\nas\\share', look, roots, lookup)).ok, true);
  assert.equal(refusedSpelling('\\\\localhost.\\share'), true);
  // no answer to the look-up, a port or SSL form, and the IPv6 forms of this PC written as a name
  const literal = async (host) => [{ address: host }];
  const lost = await judgeFolder('\\\\unknown\\share', look, roots, lookup);
  assert.deepEqual([lost.ok, Boolean(lost.refused), lost.reason], [false, false, UNREACHABLE_FOLDER], 'not a forbidden folder: the computer is not found');
  for (const [host, how] of [['nas@SSL', lookup], ['0-0-0-0-0-ffff-7f00-1.ipv6-literal.net', literal], ['0--1.ipv6-literal.net', literal]]) assert.equal((await judgeFolder(`\\\\${host}\\share`, look, roots, how)).refused, true, host);
});

test('a folder granted mid-reply is judged for a whole drive too', async () => {
  const { readFile } = await import('node:fs/promises');
  assert.match(await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8'), /wholeDrive = !checked\.copy && wholeDriveFolder\(checked\.folder\);/);
});

test('a junction and a short 8.3 name are judged by the folder they lead to', async (t) => {
  const { p, roots } = await world(t);
  await symlink(p('data'), p('work', 'link'), 'junction');
  assert.equal((await judgeFolder(p('work', 'link'), onDisk, roots)).refused, true, 'junction to the data folder');
  const long = p('Invented Program Files'); await mkdir(long);
  const short = execFileSync('cmd', ['/d', '/c', `for %I in ("${long}") do @echo %~sI`], { windowsVerbatimArguments: true }).toString().trim();
  if (!short.includes('~')) return t.diagnostic('this volume makes no short names: that half is not run');
  assert.equal((await judgeFolder(short, onDisk, { own: [], held: [long], profiles: null })).refused, true, short);
});

test('a chat keeps a folder whose computer is not found, and a removed project folder takes its always-read files with it', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /folder\?\.unreachable && workMode !== 'chat'\) return sendJson\(res, 409, \{ code: 'folder\.unreachable'/);
  assert.match(app, /await projects\.removeFile\(p\.id, i\);/);
});
