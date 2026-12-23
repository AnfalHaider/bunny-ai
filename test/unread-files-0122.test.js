// v0.1.22 fix 4: a note (never a refusal), once, at the first write of a file the request asks for: which files in a small folder were never opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterTool } from '../src/server/harness/afterTool.js';

async function folder(t, files, typed) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-unread-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [n, c] of Object.entries(files)) { await mkdir(join(dir, n, '..'), { recursive: true }); await writeFile(join(dir, n), c); }
  return { chatId: 'c-unread', root: dir, typed: [typed], state: { tasks: [] } };
}
const TEAMS = { 'status.md': '# s', 'launch.md': '# l', 'teams/backend.md': '# b', 'teams/payments.md': '# p', 'teams/legal.md': '# g', 'teams/ops.md': '# o', 'teams/docs.md': '# d', 'teams/mobile.md': '# m' };
const ASK = 'Are we good for Friday? Look at everything and tell me yes or no in out/readiness.md.';
const read = (ctx, path) => afterTool(ctx, 'read_file', { path }, `1: ${path}`);
const list = (ctx) => afterTool(ctx, 'list_files', { path: '.' }, 'status.md\nlaunch.md');
const write = (ctx, path = 'out/readiness.md', name = 'write_file') => afterTool(ctx, name, { path, content: 'no' }, `Wrote ${path} (1 lines)`);

test('"everything" in the request, one file read, then the answer file written: a note naming what was not opened', async (t) => {
  const ctx = await folder(t, TEAMS, ASK); read(ctx, 'status.md');
  const n = write(ctx);
  assert.match(n, /Not opened yet:/);
  assert.match(n, /launch\.md/); assert.match(n, /teams\/payments\.md/);
  assert.doesNotMatch(n, /status\.md/, 'the file already read is not named');
  assert.doesNotMatch(n, /readiness/, 'the file being written is not named');
  assert.match(n, /7 files/);
  assert.doesNotMatch(n, /must|have to|all of them|every file/i, 'no claim that all must be read');
});

test('more than 8 unread: 8 are named and the count is given', async (t) => {
  const many = {}; for (let i = 1; i <= 14; i += 1) many[`notes/n${String(i).padStart(2, '0')}.md`] = 'x';
  const ctx = await folder(t, many, 'Go through all the notes and put a summary in out/summary.md.');
  const n = write(ctx, 'out/summary.md');
  assert.equal((n.match(/notes\/n\d\d\.md/g) ?? []).length, 8);
  assert.match(n, /14 files/);
});

test('once: a second write gets no note', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  assert.match(write(ctx), /Not opened yet/);
  assert.equal(write(ctx, 'out/other.md'), undefined);
  assert.equal(write(ctx), undefined);
});

test('the typed words do not cover the whole, and the folder was not listed: silent', async (t) => {
  const ctx = await folder(t, TEAMS, 'Write a short summary of status.md in out/s.md.'); read(ctx, 'status.md');
  assert.equal(write(ctx, 'out/s.md'), undefined);
});

test('a folder listed and under half of it opened: a note, even without "everything"', async (t) => {
  const ctx = await folder(t, TEAMS, 'Sort out the Maple board and put what you find in out/cleanup.md.');
  list(ctx); read(ctx, 'status.md');
  assert.match(write(ctx, 'out/cleanup.md'), /Not opened yet:/);
});

test('a folder listed and half or more opened: silent', async (t) => {
  const ctx = await folder(t, TEAMS, 'Sort out the Maple board and put what you find in out/cleanup.md.');
  list(ctx); for (const f of ['status.md', 'launch.md', 'teams/backend.md', 'teams/payments.md']) read(ctx, f);
  assert.equal(write(ctx, 'out/cleanup.md'), undefined);
});

test('everything already read: silent', async (t) => {
  const ctx = await folder(t, TEAMS, ASK); for (const f of Object.keys(TEAMS)) read(ctx, f);
  assert.equal(write(ctx), undefined);
});

test('a big folder (over 30 text files), node_modules, .git, hidden and binary files: silent or ignored', async (t) => {
  const big = {}; for (let i = 0; i < 35; i += 1) big[`docs/d${i}.md`] = 'x';
  assert.equal(write(await folder(t, big, ASK)), undefined, 'big');
  const ctx = await folder(t, { 'a.md': 'x', 'node_modules/p/index.js': 'x', '.git/HEAD': 'x', '.hidden.md': 'x', 'logo.png': 'x', 'data.bin': 'x', 'dist/app.js': 'x' }, ASK); read(ctx, 'a.md');
  assert.equal(write(ctx), undefined, 'only a.md is a readable file of the chat, and it was read');
});

test('one named file to change in a code task: silent; edit_file never gets it', async (t) => {
  const ctx = await folder(t, { ...TEAMS, 'src/app.js': 'x' }, 'Fix the bug in src/app.js, look at everything it uses.');
  assert.equal(write(ctx, 'src/app.js'), undefined, 'a code file');
  assert.equal(afterTool(ctx, 'edit_file', { path: 'launch.md', old: 'a', new: 'b' }, 'Edited launch.md'), undefined);
});

test('a file the request does not name is not "the file asked for": silent', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  assert.equal(write(ctx, 'scratch/tmp.md'), undefined);
  assert.match(write(ctx), /Not opened yet/, 'the first write of the named file still gets the note');
});

test('a refused write, and a folder that cannot be read: no note and no crash', async (t) => {
  const ctx = await folder(t, TEAMS, ASK);
  assert.equal(afterTool(ctx, 'write_file', { path: 'out/readiness.md', content: 'x' }, 'ERROR: that file is protected'), undefined);
  assert.equal(afterTool({ chatId: 'c', root: join(tmpdir(), 'bunny-no-such-folder-xyz'), typed: [ASK], state: { tasks: [] } }, 'write_file', { path: 'out/readiness.md' }, 'Wrote out/readiness.md'), undefined);
  assert.equal(afterTool({ chatId: 'c', root: null, typed: [ASK], state: { tasks: [] } }, 'write_file', { path: 'out/readiness.md' }, 'Wrote out/readiness.md'), undefined);
});

test('the note joins the rules note in one result', async (t) => {
  const ctx = await folder(t, TEAMS, 'Look at everything and write the rules for Bunny to follow in rules.md.');
  const n = write(ctx, 'rules.md');
  assert.match(n, /AGENTS\.md/); assert.match(n, /Not opened yet/);
});
