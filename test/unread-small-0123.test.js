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
