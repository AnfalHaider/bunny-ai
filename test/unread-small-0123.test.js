// v0.1.23: the "Not opened yet" note also without the words for the whole: a small folder, or a file next to one already opened. Never when the files to use are named, never in a code folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterTool } from '../src/server/harness/afterTool.js';

async function folder(t, files, typed) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-unread-s-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [n, c] of Object.entries(files)) { await mkdir(join(dir, n, '..'), { recursive: true }); await writeFile(join(dir, n), c); }
  return { chatId: 'c-unread-s', root: dir, canReadFile: () => true, typed: [typed], state: { tasks: [] } };
}
const read = (ctx, path) => afterTool(ctx, 'read_file', { path }, `1: ${path}`);
const write = (ctx, path = 'out/brief.md') => afterTool(ctx, 'write_file', { path, content: 'x' }, `Wrote ${path} (3 lines)`);
const BOARD = { 'work.md': '# b', 'history.md': '# l', 'people.md': '# r' };
const ASK = 'Read the work list and write a summary in out/brief.md with one owner per item.';

test('a small folder, one file read, no words for the whole: the note names the files not opened', async (t) => {
  const ctx = await folder(t, BOARD, ASK); read(ctx, 'work.md');
  const n = write(ctx);
  assert.match(n, /Not opened yet: history\.md, people\.md/); assert.match(n, /2 files of 3/);
  assert.doesNotMatch(n, /work\.md/, 'the file read is not named'); assert.doesNotMatch(n, /brief\.md/);
  assert.equal(write(ctx, 'out/more.md'), undefined, 'once');
});

test('the request names the files to use ("from work.md"): silent', async (t) => {
  const ctx = await folder(t, BOARD, 'Write out/brief.md from work.md.'); read(ctx, 'work.md');
  assert.equal(write(ctx), undefined);
});

test('a folder of many files: only the unread files next to one already opened are named', async (t) => {
  const files = { 'top.md': '# t' }; for (let i = 1; i <= 10; i += 1) files[`notes/n${String(i).padStart(2, '0')}.md`] = 'x'; files['other/o1.md'] = 'x';
  const ctx = await folder(t, files, ASK); read(ctx, 'notes/n01.md');
  const n = write(ctx);
  assert.match(n, /notes\/n02\.md/); assert.doesNotMatch(n, /other\/o1\.md/); assert.doesNotMatch(n, /top\.md/); assert.match(n, /9 files of 12/);
});

test('a folder of many files and the unread ones are not next to any opened file: silent', async (t) => {
  const files = {}; for (let i = 1; i <= 10; i += 1) files[`notes/n${String(i).padStart(2, '0')}.md`] = 'x'; files['a/one.md'] = 'x';
  const ctx = await folder(t, files, ASK); read(ctx, 'a/one.md');
  assert.equal(write(ctx), undefined);
});

test('nothing opened at all: silent (a request that is not about reading files)', async (t) => {
  const ctx = await folder(t, BOARD, ASK);
  assert.equal(write(ctx), undefined);
});

test('every file opened: silent; a code folder: silent; a protected or hidden file is not named', async (t) => {
  const ctx = await folder(t, BOARD, ASK); read(ctx, 'work.md'); read(ctx, 'history.md'); read(ctx, 'people.md');
  assert.equal(write(ctx), undefined);
  const code = await folder(t, { ...BOARD, 'app.js': 'x' }, ASK); read(code, 'work.md');
  assert.equal(write(code), undefined, 'a code folder');
  const pkg = await folder(t, { ...BOARD, 'package.json': '{}' }, ASK); read(pkg, 'work.md');
  assert.equal(write(pkg), undefined);
  const hid = await folder(t, BOARD, ASK); hid.canReadFile = (rel) => rel !== 'people.md'; read(hid, 'work.md');
  const n = write(hid);
  assert.match(n, /history\.md/); assert.doesNotMatch(n, /people\.md/);
  const secret = await folder(t, { ...BOARD, 'credentials.md': 'x', 'server.pem': 'x' }, ASK); read(secret, 'work.md');
  assert.doesNotMatch(String(write(secret)), /credentials|\.pem/);
});

test('a leave-out that names a file still leaves it out; the old words for the whole behave as before', async (t) => {
  const ctx = await folder(t, BOARD, `${ASK} Ignore people.md.`); read(ctx, 'work.md');
  const n = write(ctx);
  assert.match(n, /history\.md/); assert.doesNotMatch(n, /people\.md/);
  const whole = await folder(t, BOARD, 'Look at everything and put the answer in out/brief.md.'); read(whole, 'work.md');
  assert.match(write(whole), /Not opened yet: history\.md, people\.md/);
});

// review (LOW, decided: leave as is): a file under a don't-change / don't-delete limit may still be READ, and the note exists to ask for reading, so it is still named
test('a file under a don\'t-change or don\'t-delete limit is still named in "Not opened yet" (reading it is allowed, and wanted)', async (t) => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { afterTool } = await import('../src/server/harness/afterTool.js'); const { limitFor } = await import('../src/server/harness/limits.js');
  for (const [typed, covered] of [["Look at everything and write the brief in out/brief.md. Don't change board.md.", 'board.md'], ['Look at everything and write the brief in out/brief.md. Do not delete log.md.', 'log.md']]) {
    const dir = await mkdtemp(join(tmpdir(), 'bunny-lim-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
    for (const n of ['board.md', 'log.md', 'roles.md', 'notes.md']) await writeFile(join(dir, n), 'x');
    const ctx = { chatId: 'c-lim', root: dir, canReadFile: () => true, typed: [typed], typedIds: ['m0'], state: { tasks: [] } };
    ctx.state.limits = limitFor({ ...ctx, saved: null, save: () => {} });
    assert.ok(ctx.state.limits, 'the limit is on');
    afterTool(ctx, 'read_file', { path: 'roles.md' }, '1: x');
    const n = afterTool(ctx, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (1 lines)');
    assert.match(n, new RegExp(`Not opened yet:[^)]*${covered.replace('.', '\\.')}`), `${covered} is named although a limit covers it`);
  }
});

// v0.1.23 A: a named folder narrows the note only in a big project; the end check brings the unread list back once
import { finishCheck } from '../src/server/harness/checklist.js';
const endCtx = (ctx) => Object.assign(ctx, { workMode: 'code', permissionMode: 'default', state: { ...ctx.state, tasks: [], checklist: [] } });
test('a small folder named in the request: its unread files are all listed (the other file in the same folder too)', async (t) => {
  const ctx = await folder(t, { 'notes/work.md': 'a', 'notes/history.md': 'b', 'notes/people.md': 'c' }, 'Read the notes folder items and write out/brief.md with one owner per item.'); read(ctx, 'notes/work.md');
  const n = write(ctx); assert.match(n, /history\.md/); assert.match(n, /people\.md/);
});
test('a big folder named in the request: only what is in it', async (t) => {
  const f = { 'notes/a.md': '1', 'notes/b.md': '2', 'other/x.md': '3' }; for (let i = 0; i < 8; i += 1) f[`misc/m${i}.md`] = 'z';
  const ctx = await folder(t, f, 'Read the notes folder and write out/brief.md with one owner per item.'); read(ctx, 'notes/a.md');
  const n = write(ctx); assert.match(n, /notes\/b\.md/); assert.doesNotMatch(n, /misc\/|other\/x/);
});
test('the end check names what is still unread, once; read files are not named', async (t) => {
  const ctx = endCtx(await folder(t, BOARD, ASK)); read(ctx, 'work.md'); write(ctx);
  read(ctx, 'history.md');
  const r = finishCheck(ctx, 'Done.'); assert.match(r.nudge, /people\.md/); assert.doesNotMatch(r.nudge, /history\.md|work\.md/);
  assert.equal(finishCheck(ctx, 'Done.').nudge, undefined, 'once');
});
test('the end check is silent when everything listed was read, in Plan mode, with no tools, and when no note was given', async (t) => {
  const a = endCtx(await folder(t, BOARD, ASK)); read(a, 'work.md'); write(a); read(a, 'history.md'); read(a, 'people.md'); assert.doesNotMatch(finishCheck(a, 'ok').nudge ?? '', /not opened|Not opened/i, 'all read: nothing unread is named (the document check of C may still speak)');
  const b = endCtx(await folder(t, BOARD, ASK)); read(b, 'work.md'); write(b); b.permissionMode = 'plan'; assert.equal(finishCheck(b, 'ok').nudge, undefined);
  const c = endCtx(await folder(t, BOARD, ASK)); read(c, 'work.md'); write(c); c.state.noTools = true; assert.equal(finishCheck(c, 'ok').nudge, undefined);
  const d = endCtx(await folder(t, BOARD, 'Write out/brief.md from work.md.')); read(d, 'work.md'); write(d); assert.equal(finishCheck(d, 'ok').nudge, undefined);
});
test('the end line of A is sent bare (no "write the summary last" wrapper)', async (t) => {
  const ctx = endCtx(await folder(t, BOARD, ASK)); read(ctx, 'work.md'); write(ctx);
  assert.equal(finishCheck(ctx, 'Done.').bare, true);
});
