// A failed edit is followed by a read that gives the content again, and the hint names the line that differs, never one from a file Bunny may not read or that holds secrets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { afterTool } from '../src/server/harness/afterTool.js';

const ctx = () => ({ state: {}, typed: ['x'] });
const read = (c, path = 'notes.md') => afterTool(c, 'read_file', { path }, 'same text');

test('read, failed edit, read: the content is given again', () => {
  for (const tool of ['edit_file', 'multi_edit']) {
    const c = ctx();
    read(c);
    afterTool(c, tool, { path: './Notes.md' }, 'ERROR: old_text was not found in notes.md');
    assert.equal(read(c), undefined, `after a failed ${tool}`);
  }
});

test('read, read with no failure in between: still "unchanged"', () => {
  const c = ctx();
  read(c);
  afterTool(c, 'edit_file', { path: 'other.md' }, 'ERROR: old_text was not found in other.md');
  assert.match(read(c).replace, /unchanged since you read it/);
});

async function miss(t, file, content, opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-diff-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, file), content);
  try { await createWorkspace(root, opts).run('edit_file', { path: file, old_text: 'const total = price + amount;\nreturn total;', new_text: 'return 0;' }, {}); } catch (err) { return err.message; }
  return '';
}
const page = ['// top', 'const total = price * amount;', 'return total;'].join('\n');

test('the first line that differs is named, with its number in the file', async (t) => {
  const e = await miss(t, 'f.txt', page);
  assert.match(e, /your line: const total = price \+ amount;; the file's line 2: const total = price \* amount;/);
});

test('a file the read rules refuse shows no line', async (t) => {
  const e = await miss(t, 'private.txt', page, { hidden: (rel) => rel === 'private.txt' });
  assert.match(e, /^old_text was not found in private\.txt/);
  assert.doesNotMatch(e, /price \*/);
});

test('a file the read rules ask about first shows no line', async (t) => {
  const e = await miss(t, 'private.txt', page, { askFirst: (rel) => rel === 'private.txt' });
  assert.match(e, /^old_text was not found in private\.txt/);
  assert.doesNotMatch(e, /price \*/);
});

test('another spelling of a refused file shows no line either', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'bunny-alias-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'private-notes.txt'), page);
  const ws = createWorkspace(root, { hidden: (rel) => rel.toLowerCase() === 'private-notes.txt' });
  // the short name Windows may give the file, and the name in other letters; a spelling that opens nothing gives no line either way
  for (const path of ['PRIVAT~1.TXT', 'Private-Notes.txt', 'private-notes.txt::$DATA']) {
    const e = await ws.run('edit_file', { path, old_text: 'const total = price + amount;', new_text: 'x' }, {}).then(() => '', (err) => err.message);
    assert.doesNotMatch(e, /price \*/, path);
  }
});

test('a secrets file, by name or by what is in it, shows no line', async (t) => {
  assert.doesNotMatch(await miss(t, '.env', page), /price \*/);
  const e = await miss(t, 'f.txt', `${page}\napi_key = "abcdefgh12345678"`);
  assert.match(e, /^old_text was not found in f\.txt/);
  assert.doesNotMatch(e, /price \*/);
});
