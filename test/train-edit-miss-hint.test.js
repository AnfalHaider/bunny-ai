import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function missed(t, before, name, args, viaCard) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-hint-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'f.txt');
  writeFileSync(file, before);
  const ws = createWorkspace(root);
  let call = { path: 'f.txt', ...args };
  if (viaCard) call = (await ws.tidy(name, call)).args;
  let error = '';
  try { await ws.run(name, call, viaCard ? { tidied: true } : {}); } catch (err) { error = err.message; }
  assert.equal(readFileSync(file, 'utf8'), before, 'a missed edit writes nothing');
  return error;
}
const lines = Array.from({ length: 30 }, (_, i) => `line number ${i + 1} of the page`);
lines[11] = 'const total = price * amount;';
lines[12] = 'return total;';
const page = lines.join('\r\n');

for (const viaCard of [false, true]) {
  const how = viaCard ? 'through the card' : 'straight';
  test(`shows the closest lines with their numbers (${how})`, async (t) => {
    const e = await missed(t, page, 'edit_file', { old_text: 'const total = price + amount;\nreturn total', new_text: 'return 0;' }, viaCard);
    assert.match(e, /^old_text was not found in f\.txt/);
    assert.match(e, /12: const total = price \* amount;\n13: return total;/);
    assert.ok(e.split('\n').length <= 14);
  });
  test(`says when the edit may be done already (${how})`, async (t) => {
    const e = await missed(t, page, 'edit_file', { old_text: 'const total = 0;', new_text: 'const total = price * amount;\nreturn total;' }, viaCard);
    assert.match(e, /already in the file/);
  });
  test(`shows no lines when nothing is alike (${how})`, async (t) => {
    const e = await missed(t, page, 'edit_file', { old_text: 'zebra giraffe\nelephant', new_text: 'lion' }, viaCard);
    assert.match(e, /Read the file again/);
    assert.doesNotMatch(e, /closest/);
  });
  test(`multi_edit names the edit and helps too (${how})`, async (t) => {
    const e = await missed(t, page, 'multi_edit', { edits: [{ old_text: 'line number 1 of the page', new_text: 'first' }, { old_text: 'const total = price + amount;', new_text: 'x' }] }, viaCard);
    assert.match(e, /^edit 2's old_text was not found in f\.txt\. Nothing was changed/);
    assert.match(e, /12: const total/);
  });
}