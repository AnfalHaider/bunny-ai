import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function edited(t, before, args, viaCard) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-mixed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'f.txt');
  writeFileSync(file, before);
  const ws = createWorkspace(root);
  let call = { path: 'f.txt', ...args };
  if (viaCard) call = (await ws.tidy('edit_file', call)).args;
  let error = '';
  try { await ws.run('edit_file', call, viaCard ? { tidied: true } : {}); } catch (err) { error = err.message; }
  return { text: readFileSync(file, 'utf8'), error };
}
const mixed = 'a\nb\nmid\na\r\nb\r\nend';
for (const viaCard of [false, true]) {
  const how = viaCard ? 'through the card' : 'straight';
  test(`a text found with both line endings is two places (${how})`, async (t) => {
    const r = await edited(t, mixed, { old_text: 'a\nb', new_text: 'X' }, viaCard);
    assert.match(r.error, /appears 2 times/);
    assert.equal(r.text, mixed, 'nothing was written');
  });
  test(`replace_all changes both and keeps each line ending (${how})`, async (t) => {
    const r = await edited(t, mixed, { old_text: 'a\nb', new_text: 'X\nY', replace_all: true }, viaCard);
    assert.equal(r.error, '');
    assert.equal(r.text, 'X\nY\nmid\nX\r\nY\r\nend');
  });
  test(`old_text that starts and ends with a line break (${how})`, async (t) => {
    const r = await edited(t, 'a\r\nb\r\nc', { old_text: '\nb\n', new_text: '\nB\n' }, viaCard);
    assert.equal(r.error, '');
    assert.equal(r.text, 'a\r\nB\r\nc');
  });
  test(`a match at the very end of a file with no last line break (${how})`, async (t) => {
    const r = await edited(t, 'x\r\na\r\nb', { old_text: 'a\nb', new_text: 'A\nB' }, viaCard);
    assert.equal(r.error, '');
    assert.equal(r.text, 'x\r\nA\r\nB');
  });
}