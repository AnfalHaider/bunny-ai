import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

// Every case runs twice: straight, and the way the app runs it (tidy for the card, then run with tidied: true).
async function edited(t, name, before, args, viaCard) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-ins-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'f.txt');
  writeFileSync(file, before);
  const ws = createWorkspace(root);
  let call = { path: 'f.txt', ...args };
  if (viaCard) call = (await ws.tidy(name, call)).args;
  await ws.run(name, call, viaCard ? { tidied: true } : {});
  return readFileSync(file, 'utf8');
}
const cases = [
  ['new lines in a CRLF file', 'edit_file', 'a\r\nb\r\n', { old_text: 'b', new_text: 'b\nc' }, 'a\r\nb\r\nc\r\n'],
  ['replace_all in a CRLF file', 'edit_file', 'x\r\nb\r\nb\r\n', { old_text: 'b', new_text: 'b\nc', replace_all: true }, 'x\r\nb\r\nc\r\nb\r\nc\r\n'],
  ['multi_edit in a CRLF file', 'multi_edit', 'a\r\nb\r\n', { edits: [{ old_text: 'b', new_text: 'b\nc' }] }, 'a\r\nb\r\nc\r\n'],
  ['a LF file stays LF', 'edit_file', 'a\nb\n', { old_text: 'b', new_text: 'b\nc' }, 'a\nb\nc\n'],
  ['a mixed file is not forced to one ending', 'edit_file', 'a\r\nb\nc\r\n', { old_text: 'b', new_text: 'b\nd' }, 'a\r\nb\nd\nc\r\n'],
];
for (const viaCard of [false, true]) {
  for (const [title, name, before, args, after] of cases) {
    test(`${title} (${viaCard ? 'through the card' : 'straight'})`, async (t) => {
      assert.equal(await edited(t, name, before, args, viaCard), after);
    });
  }
}