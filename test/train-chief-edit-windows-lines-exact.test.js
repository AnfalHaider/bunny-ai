import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

// Every case runs twice: straight, and the way the app runs it (tidy for the card, then run with tidied: true).
async function edited(t, name, before, args, viaCard) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-ends-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'f.txt');
  writeFileSync(file, before);
  const ws = createWorkspace(root);
  let call = { path: 'f.txt', ...args };
  let note = '';
  if (viaCard) { const settled = await ws.tidy(name, call); call = settled.args; note = settled.note ?? ''; }
  try { const said = await ws.run(name, call, viaCard ? { tidied: true } : {}); return { text: readFileSync(file, 'utf8'), said: String(said) + note }; }
  catch (err) { return { text: readFileSync(file, 'utf8'), error: err.message }; }
}

const cases = [
  ['two lines, \\r\\n file', 'edit_file', 'a\r\nb\r\nc\r\nd\r\n', { old_text: 'b\nc', new_text: 'B\nC' }, 'a\r\nB\r\nC\r\nd\r\n'],
  ['more new lines than old', 'edit_file', 'a\r\nb\r\nc\r\nd', { old_text: 'b\nc', new_text: '1\n2\n3' }, 'a\r\n1\r\n2\r\n3\r\nd'],
  ['\\n file', 'edit_file', 'a\nb\nc\n', { old_text: 'a\nb', new_text: 'A\nB' }, 'A\nB\nc\n'],
  ['mixed file', 'edit_file', 'a\r\nb\nc\r\nd\n', { old_text: 'a\nb\nc', new_text: 'A\nB\nC' }, 'A\r\nB\nC\r\nd\n'],
  ['replace_all, two places', 'edit_file', 'a\r\nb\r\nx\r\na\r\nb\r\n', { old_text: 'a\nb', new_text: 'A\nB', replace_all: true }, 'A\r\nB\r\nx\r\nA\r\nB\r\n'],
  ['copied line numbers', 'edit_file', 'a\r\nb\r\nc\r\n', { old_text: '2: b\n3: c', new_text: '2: B\n3: C' }, 'a\r\nB\r\nC\r\n'],
  ['multi_edit, second builds on first', 'multi_edit', 'a\r\nb\r\nc\r\n', { edits: [{ old_text: 'a\nb', new_text: 'A\nB' }, { old_text: 'B\nc', new_text: 'B\nC' }] }, 'A\r\nB\r\nC\r\n']
];
for (const viaCard of [false, true]) {
  const how = viaCard ? 'through the card' : 'straight';
  for (const [title, name, before, args, after] of cases) test(`${title} (${how})`, async (t) => {
    const r = await edited(t, name, before, args, viaCard);
    assert.equal(r.error, undefined);
    assert.equal(r.text, after);
  });
  test(`two places without replace_all are refused (${how})`, async (t) => {
    const r = await edited(t, 'edit_file', 'a\r\nb\r\na\r\nb\r\n', { old_text: 'a\nb', new_text: 'X' }, viaCard);
    assert.match(r.error, /appears 2 times/);
    assert.equal(r.text, 'a\r\nb\r\na\r\nb\r\n');
  });
  test(`text that is not there is still an error (${how})`, async (t) => {
    const r = await edited(t, 'edit_file', 'a\r\nb\r\n', { old_text: 'a\nz', new_text: 'X' }, viaCard);
    assert.match(r.error, /was not found/);
  });
  test(`a line-ending match does not talk about line numbers (${how})`, async (t) => {
    const r = await edited(t, 'edit_file', 'a\r\nb\r\n', { old_text: 'a\nb', new_text: 'A\nB' }, viaCard);
    assert.doesNotMatch(r.said, /line numbers/i);
  });
}
