/**
 * v0.1.21 L3: every text or code read carries line numbers ("N: text"), so a model cites line 6 for line 6.
 * What it copies back from a read (an edit's old/new text, a whole file written) never saves the numbers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace, workspaceToolDefinitions } from '../src/server/workspace.js';
import { stripLineNumbers } from '../src/server/lineNumbers.js';
import { fitResult } from '../src/server/chat.js';

async function ws(t, files = {}, opts = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-l3-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [n, c] of Object.entries(files)) await writeFile(join(dir, n), c);
  return { dir, w: createWorkspace(dir, opts) };
}

test('a whole-file read numbers every line, the way a ranged read does', async (t) => {
  const { w } = await ws(t, { 'a.js': 'one\ntwo\n\nfour' });
  assert.equal(await w.run('read_file', { path: 'a.js' }), '1: one\n2: two\n3: \n4: four');
  assert.equal(await w.run('read_file', { path: 'a.js', start_line: 2, end_line: 3 }), '2: two\n3: ');
});

test('a folder listing and a missing-newline file are not numbered wrongly; a trailing newline adds no empty numbered line', async (t) => {
  const { w } = await ws(t, { 'a.txt': 'x\ny\n' });
  assert.equal(await w.run('read_file', { path: 'a.txt' }), '1: x\n2: y');
  assert.match(await w.run('read_file', { path: '.' }), /^\(that is a folder/);
});

test('a read cut at the limit says which line it stopped at and how to read on, and loses no more of the file than before', async (t) => {
  const line = 'x'.repeat(99);
  const text = Array.from({ length: 3000 }, () => line).join('\n'); // 300,000 characters
  const { w } = await ws(t, { 'big.txt': text });
  const out = await w.run('read_file', { path: 'big.txt' });
  const m = /stopped (?:at|inside) line (\d+); read on with start_line (\d+)/.exec(out);
  assert.ok(m, out.slice(-200));
  const stoppedAt = Number(m[1]);
  assert.ok(stoppedAt >= 2000, `the same 200,000 characters of the file are kept (got ${stoppedAt} lines)`);
  assert.ok(Number(m[2]) === stoppedAt || Number(m[2]) === stoppedAt + 1);
});

test('the result limit keeps as much of the file as before, and names the lines left out', () => {
  const lines = Array.from({ length: 2000 }, (_, i) => `${i + 1}: ${'y'.repeat(40)}`).join('\n');
  const out = fitResult('read_file', lines);
  assert.match(out, /Lines \d+ to \d+ were left out; read them with start_line \d+ and end_line \d+/);
  const plainKept = fitResult('read_file', lines.replace(/^\d+: /gm, '')).length; // before: unnumbered
  assert.ok(out.length >= plainKept, 'numbers do not cost more of the file');
});

test('edit_file: old and new text copied from a read with its numbers are stripped when every line has one in order; real content with "12: " survives', async (t) => {
  const { w, dir } = await ws(t, { 'a.js': 'alpha\nbeta\ngamma\n', 'n.txt': '12: keep me\nplain\n' });
  await w.run('read_file', { path: 'a.js' });
  const r = await w.run('edit_file', { path: 'a.js', old_text: '2: beta\n3: gamma', new_text: '2: BETA\n3: GAMMA' });
  assert.equal(await readFile(join(dir, 'a.js'), 'utf8'), 'alpha\nBETA\nGAMMA\n');
  assert.match(r, /line numbers/i);
  // the file's own "12: " text is found literally and edited as typed
  await w.run('edit_file', { path: 'n.txt', old_text: '12: keep me', new_text: '12: kept' });
  assert.equal(await readFile(join(dir, 'n.txt'), 'utf8'), '12: kept\nplain\n');
  // out of order, or one line without a number: left exactly as typed (so it is not found)
  await assert.rejects(w.run('edit_file', { path: 'a.js', old_text: '3: GAMMA\n2: BETA', new_text: 'x' }), /not found/);
  await assert.rejects(w.run('edit_file', { path: 'a.js', old_text: '2: BETA\nGAMMA', new_text: 'x' }), /not found/);
});

test('multi_edit strips the numbers the same way', async (t) => {
  const { w, dir } = await ws(t, { 'a.js': 'a\nb\nc\n' });
  await w.run('multi_edit', { path: 'a.js', edits: [{ old_text: '1: a', new_text: '1: A' }, { old_text: '2: b\n3: c', new_text: '2: B\n3: C' }] });
  assert.equal(await readFile(join(dir, 'a.js'), 'utf8'), 'A\nB\nC\n');
});

test('write_file: a whole file copied back to the SAME path it was read from is saved without its numbers and keeps the final newline', async (t) => {
  const { w, dir } = await ws(t, { 'a.js': 'alpha one\nbeta two\ngamma three\n', 'n.js': 'xxx one\nyyy two' }, { readLog: new Map() });
  const copy = await w.run('read_file', { path: 'a.js' });
  const r = await w.run('write_file', { path: 'a.js', content: copy });
  assert.equal(await readFile(join(dir, 'a.js'), 'utf8'), 'alpha one\nbeta two\ngamma three\n');
  assert.match(r, /line numbers/i);
  await w.run('write_file', { path: 'n.js', content: await w.run('read_file', { path: 'n.js' }) });
  assert.equal(await readFile(join(dir, 'n.js'), 'utf8'), 'xxx one\nyyy two', 'no final newline in the original, none added');
  // two thirds of the lines equal: a copy with one line changed is still a copy
  const five = await ws(t, { 'f.txt': 'line one\nline two\nline three\nline four\nline five\n' }, { readLog: new Map() });
  const read5 = await five.w.run('read_file', { path: 'f.txt' });
  await five.w.run('write_file', { path: 'f.txt', content: read5.replace('3: line three', '3: changed') });
  assert.equal(await readFile(join(five.dir, 'f.txt'), 'utf8'), 'line one\nline two\nchanged\nline four\nline five\n');
});

test('write_file copy rule (Tech Lead): another path, a YAML map made from a read, brace lines, and a same-path copy with half its lines changed are all saved as typed', async (t) => {
  const { w, dir } = await ws(t, { 'errors.txt': 'Not found\nDenied\nTimed out\n', 'c.js': 'function f() {\n  return 1;\n}\n', 'h.txt': 'aaa one\nbbb two\nccc three\nddd four\n' }, { readLog: new Map() });
  const read = await w.run('read_file', { path: 'errors.txt' });
  // the person asked for a YAML map; "1: Not found" are its keys
  const yaml = read; // every line matches the read, but the destination is another file
  await w.run('write_file', { path: 'errors.yml', content: yaml });
  assert.equal(await readFile(join(dir, 'errors.yml'), 'utf8'), yaml, 'another path: as typed');
  const rb = await w.run('read_file', { path: 'c.js' });
  await w.run('write_file', { path: 'braces.txt', content: '1: {\n3: }\n' });
  assert.equal(await readFile(join(dir, 'braces.txt'), 'utf8'), '1: {\n3: }\n', 'lines of fewer than 3 characters never prove a copy');
  await w.run('write_file', { path: 'c.js', content: '1: {\n2: x\n3: }\n' });
  assert.equal(await readFile(join(dir, 'c.js'), 'utf8'), '1: {\n2: x\n3: }\n');
  assert.ok(rb);
  const rh = await w.run('read_file', { path: 'h.txt' });
  const half = rh.replace('2: bbb two', '2: BBB').replace('4: ddd four', '4: DDD');
  const r = await w.run('write_file', { path: 'h.txt', content: half });
  assert.equal(await readFile(join(dir, 'h.txt'), 'utf8'), half, 'half the lines changed: saved as typed');
  assert.match(r, /this text has line numbers like a read/);
});

test('write_file: real numbered content is saved as typed, with a note, whatever was read before', async (t) => {
  const { w, dir } = await ws(t, { 'other.txt': 'a\nb\n', 'codes.yml': 'x: 1\n' }, { readLog: new Map() });
  await w.run('read_file', { path: 'other.txt' });
  const yaml = '1: Not found\n2: Denied\n3: Timed out\n';
  const r = await w.run('write_file', { path: 'errors.yml', content: yaml });
  assert.equal(await readFile(join(dir, 'errors.yml'), 'utf8'), yaml);
  assert.match(r, /this text has line numbers like a read; if they came from one, write it again without them/);
  await w.run('write_file', { path: 'steps.txt', content: '7: open\n8: close\n' });
  assert.equal(await readFile(join(dir, 'steps.txt'), 'utf8'), '7: open\n8: close\n');
  await w.run('read_file', { path: 'codes.yml' });
  await w.run('write_file', { path: 'codes.yml', content: '1: one\n2: two\n' });
  assert.equal(await readFile(join(dir, 'codes.yml'), 'utf8'), '1: one\n2: two\n');
  const fresh = await ws(t, {}, { readLog: new Map() });
  await fresh.w.run('write_file', { path: 'list.txt', content: '1: buy milk\n2: buy eggs\n' });
  assert.equal(await readFile(join(fresh.dir, 'list.txt'), 'utf8'), '1: buy milk\n2: buy eggs\n', 'nothing read yet: as typed, no note');
});

test('edit_file replace_all: one line on its own is never stripped', async (t) => {
  const { w, dir } = await ws(t, { 'a.txt': 'x\ny\nx\n' }, { readLog: new Map() });
  await w.run('read_file', { path: 'a.txt' });
  await assert.rejects(w.run('edit_file', { path: 'a.txt', old_text: '1: x', new_text: '1: z', replace_all: true }), /not found/);
  assert.equal(await readFile(join(dir, 'a.txt'), 'utf8'), 'x\ny\nx\n');
  await w.run('edit_file', { path: 'a.txt', old_text: '2: y\n3: x', new_text: '2: Y\n3: X', replace_all: true });
  assert.equal(await readFile(join(dir, 'a.txt'), 'utf8'), 'x\nY\nX\n');
});

test('tidy: the write and edit are settled once, before the card, and the run saves exactly that', async (t) => {
  const { w, dir } = await ws(t, { 'a.js': 'aaa\nbbb\nccc\n' }, { readLog: new Map() });
  const copy = await w.run('read_file', { path: 'a.js' });
  const tidy = await w.tidy('write_file', { path: 'a.js', content: copy }); // the same path the read came from
  assert.equal(tidy.args.content, 'aaa\nbbb\nccc\n');
  assert.match(tidy.note, /line numbers/i);
  await w.run('write_file', { ...tidy.args, path: 'b.js' }, { tidied: true });
  assert.equal(await readFile(join(dir, 'b.js'), 'utf8'), tidy.args.content);
  const e = await w.tidy('edit_file', { path: 'a.js', old_text: '2: bbb\n3: ccc', new_text: '2: B\n3: C' });
  assert.deepEqual([e.args.old_text, e.args.new_text], ['bbb\nccc', 'B\nC']);
  const plain = await w.tidy('edit_file', { path: 'a.js', old_text: 'aaa', new_text: 'A' });
  assert.deepEqual(plain.args, { path: 'a.js', old_text: 'aaa', new_text: 'A' });
  assert.equal(plain.note, undefined);
  // a tidied call is not stripped again
  await w.run('write_file', { path: 'c.txt', content: '1: x\n2: y\n' }, { tidied: true });
  assert.equal(await readFile(join(dir, 'c.txt'), 'utf8'), '1: x\n2: y\n');
});

test('stripLineNumbers: only a whole, in-order run of two or more lines (or one in edit text) is taken off', () => {
  assert.equal(stripLineNumbers('5: a\n6: b\n7: '), 'a\nb\n');
  assert.equal(stripLineNumbers('1: a\n3: b'), null);
  assert.equal(stripLineNumbers('1: a\nb'), null);
  assert.equal(stripLineNumbers('plain'), null);
  assert.equal(stripLineNumbers('9: x', { single: true }), 'x');
  assert.equal(stripLineNumbers('9: x'), null);
});

test('search_files lines already carry line numbers', async (t) => {
  const { w } = await ws(t, { 'a.js': 'x\nfind me\n' });
  assert.match(await w.run('search_files', { query: 'find me' }), /a\.js:2: find me/);
});

test('the read_file description tells the model to cite these numbers and that they are not part of the file', async (t) => {
  const { w } = await ws(t);
  const d = workspaceToolDefinitions().find((x) => x.function.name === 'read_file').function.description;
  assert.match(d, /line number/i);
  assert.match(d, /not part of the file/i);
});
