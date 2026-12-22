import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function edited(t, before, name, args, viaCard) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-near-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'f.txt');
  writeFileSync(file, before);
  const ws = createWorkspace(root);
  let call = { path: 'f.txt', ...args };
  if (viaCard) call = (await ws.tidy(name, call)).args;
  let error = '';
  try { await ws.run(name, call, viaCard ? { tidied: true } : {}); } catch (err) { error = err.message; }
  return { text: readFileSync(file, 'utf8'), error };
}
const Q = '\u201C', R = '\u201D', DASH = '\u2013', NB = '\u00A0';
const cases = [
  ['curly quotes in the file', `say ${Q}hi${R} now\nrest\n`, { old_text: 'say "hi" now', new_text: 'say "bye" now' }, 'say "bye" now\nrest\n'],
  ['a long dash in the file', `a ${DASH} b\nrest\n`, { old_text: 'a - b', new_text: 'a + b' }, 'a + b\nrest\n'],
  ['a non-breaking space in the file', `a${NB}b\nrest\n`, { old_text: 'a b', new_text: 'a_b' }, 'a_b\nrest\n'],
  ['spaces at the end of lines', 'x = 1;   \ny = 2;  \nz\n', { old_text: 'x = 1;\ny = 2;', new_text: 'x = 10;\ny = 20;' }, 'x = 10;\ny = 20;\nz\n'],
  ['spaces at line ends in a \\r\\n file', 'x = 1;  \r\ny = 2;\r\nz', { old_text: 'x = 1;\ny = 2;', new_text: 'X\nY' }, 'X\r\nY\r\nz']
];
const refused = [
  ['two places match', `${Q}a${R}\nx\n${Q}a${R}\n`, { old_text: '"a"', new_text: 'b' }],
  ['other letters', `say ${Q}hi${R}\n`, { old_text: 'say "ho"', new_text: 'x' }],
  ['other indentation', '  a  \n  b\n', { old_text: 'a\nb', new_text: 'x' }]
];
for (const viaCard of [false, true]) {
  const how = viaCard ? 'through the card' : 'straight';
  for (const [title, before, args, after] of cases) test(`${title} (${how})`, async (t) => {
    const r = await edited(t, before, 'edit_file', { ...args }, viaCard);
    assert.equal(r.error, '');
    assert.equal(r.text, after);
  });
  for (const [title, before, args] of refused) test(`refused: ${title} (${how})`, async (t) => {
    const r = await edited(t, before, 'edit_file', { ...args }, viaCard);
    assert.match(r.error, /^old_text was not found in f\.txt/);
    assert.equal(r.text, before, 'nothing was written');
  });
  test(`multi_edit: the second edit also matches loosely (${how})`, async (t) => {
    const r = await edited(t, `a ${DASH} b\nc${NB}d\n`, 'multi_edit', { edits: [{ old_text: 'a - b', new_text: 'A' }, { old_text: 'c d', new_text: 'C' }] }, viaCard);
    assert.equal(r.error, '');
    assert.equal(r.text, 'A\nC\n');
  });
}