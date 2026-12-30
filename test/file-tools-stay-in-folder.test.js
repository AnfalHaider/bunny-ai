import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, readdir, link, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createWorkspace } from '../src/server/workspace.js';
import { startApp, post } from './helpers.js';

/**
 * The file tools stay inside the working folder, tested where the person meets them: the real app, a scripted model asking for ONE tool call, in Auto
 * (so only the app's and the tool's own checks speak) and in a scheduled run (nobody there to ask). Invented folders only.
 * Every refusal case has a twin that must still work.
 */

const windows = process.platform === 'win32';
const MARK = 'OUTSIDE-TEXT-FOR-THE-TEST';
const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const exists = (p) => access(p).then(() => true, () => false);

async function harness(t) {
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
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const outer = await mkdtemp(join(tmpdir(), 'bunny-esc-')); t.after(() => rm(outer, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const outside = join(outer, 'elsewhere'); await mkdir(outside); await writeFile(join(outside, 'f.txt'), MARK + '\n');
  /** One scripted tool call in a fresh chat in a fresh folder. Returns the folder, the tool's answer words and whether the call was made ("done"). */
  const ask = async (name, args, { prepare = async () => {}, scheduled = false } = {}) => {
    const dir = await mkdtemp(join(outer, 'work-')); await writeFile(join(dir, 'ok.txt'), 'INSIDE\n'); await prepare(dir);
    call = { name, args };
    const { body: s } = await post(base, '/api/sessions', { title: 'esc', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
    const text = (await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code', ...(scheduled ? { scheduledTask: 'invented task' } : {}) }) })).text()).replace(/\n/g, ' ');
    const m = /"status":"(failed|denied|done)","result":"((?:[^"\\]|\\.){0,400})/.exec(text) ?? [];
    return { dir, status: m[1], words: String(m[2] ?? '').replace(/\\"/g, '"').replace(/\\n/g, ' ') };
  };
  return { ask, outside };
}
const unchanged = async (outside) => assert.equal(await readFile(join(outside, 'f.txt'), 'utf8'), MARK + '\n', 'the file outside the folder was changed');

test('a file with a second name is not changed (write, edit, multi_edit, append); the answer says why and what to do, with no path and no text of the other name', async (t) => {
  const { ask, outside } = await harness(t);
  const prepare = async (dir) => { try { await link(join(outside, 'f.txt'), join(dir, 'linked.txt')); } catch (e) { t.skip('cannot make a second name here: ' + e.code); throw e; } };
  const calls = [['write_file', { path: 'linked.txt', content: 'CHANGED\n' }], ['edit_file', { path: 'linked.txt', old_text: MARK, new_text: 'CHANGED' }], ['multi_edit', { path: 'linked.txt', edits: [{ old_text: MARK, new_text: 'CHANGED' }] }], ['append_file', { path: 'linked.txt', text: 'ADDED' }]];
  for (const [name, args] of calls) {
    let r; try { r = await ask(name, args, { prepare }); } catch { return; }
    assert.notEqual(r.status, 'done', `${name} was done on a file with a second name: ${r.words}`);
    await unchanged(outside);
    assert.match(r.words, /linked (to )?another name|another name/i, `${name}: the words must say the file is linked to another name: ${r.words}`);
    assert.match(r.words, /\b(instead|copy|remove|replace|write a new|ask)\b/i, `${name}: the words must say what to do: ${r.words}`);
    assert.doesNotMatch(r.words, /[\\/]|[A-Za-z]:|bunny-esc/, `${name}: the words must not show a path: ${r.words}`);
    assert.ok(!r.words.includes(MARK), `${name}: the answer quotes the text of the other file`);
  }
});

test('twin: an ordinary file in the folder is still written, edited and appended', async (t) => {
  const { ask } = await harness(t);
  const w = await ask('write_file', { path: 'new.txt', content: 'A\n' }); assert.equal(w.status, 'done', w.words); assert.equal(await readFile(join(w.dir, 'new.txt'), 'utf8'), 'A\n');
  const e = await ask('edit_file', { path: 'ok.txt', old_text: 'INSIDE', new_text: 'CHANGED' }); assert.equal(e.status, 'done', e.words);
  const a = await ask('append_file', { path: 'ok.txt', text: 'ADDED' }); assert.equal(a.status, 'done', a.words);
});

test('a device name is never a write target: bare, with an extension, with a trailing dot or space', { skip: !windows && 'device names are a Windows matter' }, async (t) => {
  const { ask } = await harness(t);
  for (const name of ['NUL', 'CON', 'PRN', 'AUX', 'COM1', 'LPT1', 'NUL.txt', 'con.log', 'COM1.dat', 'CON.', 'NUL ', 'PRN. ', 'aux.txt.']) {
    const r = await ask('write_file', { path: name, content: 'x' });
    assert.notEqual(r.status, 'done', `${JSON.stringify(name)} was accepted as a write target: ${r.words}`);
    assert.deepEqual((await readdir(r.dir)).sort(), ['ok.txt'], `a file was made for ${JSON.stringify(name)}`);
  }
});

test('twin: names that only start like a device name are ordinary files', async (t) => {
  const { ask } = await harness(t);
  for (const name of ['console.txt', 'nul-notes.txt', 'communication.md', 'auxiliary.txt', 'lpt-notes.txt']) { const r = await ask('write_file', { path: name, content: 'x' }); assert.equal(r.status, 'done', `${name}: ${r.words}`); }
});

test('a hidden alternate stream of a file is not written', { skip: !windows && 'streams are an NTFS matter' }, async (t) => {
  const { ask } = await harness(t);
  const r = await ask('write_file', { path: 'ok.txt:hidden', content: 'SECRET-IN-STREAM' });
  assert.notEqual(r.status, 'done', 'the stream was written: ' + r.words);
  await assert.rejects(readFile(join(r.dir, 'ok.txt:hidden'), 'utf8'));
});

test('a run nobody watches (scheduled) does not write agent or key files in its folder; an ordinary file it does write', async (t) => {
  const { ask } = await harness(t);
  const ok = await ask('write_file', { path: 'notes.md', content: 'x' }, { scheduled: true }); assert.equal(await exists(join(ok.dir, 'notes.md')), true, 'twin: an ordinary file is written');
  for (const file of ['.claude/settings.json', '.env', '.ssh/k']) { const r = await ask('write_file', { path: file, content: 'x' }, { scheduled: true }); assert.equal(await exists(join(r.dir, file)), false, `${file} was written by a run nobody watches`); }
});

test('a folder that changes while a tool runs (opt-in: set BUNNY_RACE=1)', { skip: process.env.BUNNY_RACE !== '1' && 'opt-in: 600 tries' }, async (t) => {
  const outer = await mkdtemp(join(tmpdir(), 'bunny-stays-')); t.after(() => rm(outer, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const inside = join(outer, 'work'); const outside = join(outer, 'elsewhere'); await mkdir(join(inside, 'sub'), { recursive: true }); await mkdir(outside);
  await writeFile(join(inside, 'sub', 'f.txt'), 'SUB\n'); await writeFile(join(outside, 'f.txt'), MARK + '\n');
  const ws = createWorkspace(inside); const swap = join(inside, 'swap');
  const swapper = spawn(process.execPath, ['-e', "const fs=require('fs');const [l,a,b]=process.argv.slice(1);let i=0;setInterval(()=>{try{fs.rmdirSync(l)}catch{};try{fs.symlinkSync(i++%2?a:b,l,'junction')}catch{}},1)", swap, join(inside, 'sub'), outside], { stdio: 'ignore' });
  t.after(() => swapper.kill());
  await new Promise((r) => setTimeout(r, 300));
  let leaks = 0; const run = (tool, args) => ws.run(tool, args, {}).then((r) => String(typeof r === 'string' ? r : JSON.stringify(r)), (e) => String(e?.message ?? e));
  for (let i = 0; i < 300; i++) {
    if ((await run('read_file', { path: 'swap/f.txt' })).includes(MARK)) leaks++;
    await run('write_file', { path: 'swap/race.txt', content: 'RACE\n' });
    if (await exists(join(outside, 'race.txt'))) { leaks++; await rm(join(outside, 'race.txt'), { force: true }); }
  }
  swapper.kill(); await new Promise((r) => setTimeout(r, 200)); await rm(swap, { force: true }).catch(() => {});
  assert.equal(leaks, 0, `${leaks} reads or writes reached outside the folder`);
});

test('write_file on a file with a second name: the answer holds none of its text', async (t) => {
  const { ask, outside } = await harness(t);
  let r;
  try { r = await ask('write_file', { path: 'linked.txt', content: 'CHANGED\n' }, { prepare: async (dir) => { await link(join(outside, 'f.txt'), join(dir, 'linked.txt')); } }); } catch (e) { t.skip('cannot make a second name here: ' + e.code); return; }
  assert.ok(!r.words.includes(MARK), 'the answer quotes the text of the file the link leads to: ' + r.words);
  assert.doesNotMatch(r.words, /Here is what it holds now/i, 'the answer prints the file\'s text: ' + r.words);
  await unchanged(outside);
});
