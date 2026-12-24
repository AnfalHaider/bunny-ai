/**
 * v0.1.23 version A: a whole-file write over an existing file whose text is not in front of the model is refused ONCE with the current text;
 * and after a refusal (declined card, denying rule, typed limit) the end check and the nudges stay quiet: the closing line only says what is open.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { overwriteGate } from '../src/server/harness/overwrite.js';

const folder = (t, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-ow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  return root;
};
const ctx = (root, b = {}, extra = {}) => ({ workMode: 'code', root, canReadFile: () => true, state: { b }, ...extra });

test('an existing non-empty file never read or written in this reply: refused once with its text; the same write again goes through', (t) => {
  const root = folder(t, { 'out/qa-report.md': '# QA\n1. coupon fails\n2. stock fails\n' });
  const c = ctx(root);
  const first = overwriteGate(c, 'write_file', { path: 'out/qa-report.md', content: 'short' });
  assert.match(first.error, /already exists/);
  assert.match(first.error, /1\. coupon fails/);
  assert.match(first.error, /write the whole file again|edit_file/);
  assert.equal(overwriteGate(c, 'write_file', { path: 'out/qa-report.md', content: 'short' }), null, 'told once');
});

test('no refusal when its text is in front of the model, or there is nothing to lose', (t) => {
  const root = folder(t, { 'a.md': 'old', 'empty.md': '', 'hidden.md': 'secret' });
  assert.equal(overwriteGate(ctx(root, { readFiles: ['a.md'] }), 'write_file', { path: 'a.md', content: 'x' }), null, 'read in this reply');
  assert.equal(overwriteGate(ctx(root, { okWrites: ['a.md'] }), 'write_file', { path: 'a.md', content: 'x' }), null, 'written in this reply');
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'new.md', content: 'x' }), null, 'does not exist');
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'empty.md', content: 'x' }), null, 'empty');
  assert.equal(overwriteGate(ctx(root), 'edit_file', { path: 'a.md', old_text: 'o', new_text: 'n' }), null, 'edit_file is not touched');
  assert.equal(overwriteGate(ctx(root, {}, { canReadFile: (p) => !/hidden/.test(p) }), 'write_file', { path: 'hidden.md', content: 'x' }), null, 'hidden by the read rules: not shown');
  assert.equal(overwriteGate(ctx(root, {}, { workMode: 'chat' }), 'write_file', { path: 'a.md', content: 'x' }), null);
});

test('a secrets file (.env, keys) is never shown; a huge file is not read whole; a long text is cut at 20000 characters', (t) => {
  const root = folder(t, { '.env': 'API_KEY=sk-live-123', 'config/credentials.json': '{"token":"x"}', 'notes.md': 'x'.repeat(30000) });
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: '.env', content: 'x' }), null, '.env: nothing shown');
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'config/credentials.json', content: 'x' }), null);
  const r = overwriteGate(ctx(root), 'write_file', { path: 'notes.md', content: 'x' });
  assert.match(r.error, /the first 20000 characters of 30000 bytes/);
  assert.ok(r.error.length < 21000 + 900, r.error.length);
  fs.writeFileSync(path.join(root, 'big.txt'), Buffer.alloc(6 * 1024 * 1024, 97));
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'big.txt', content: 'x' }), null, 'over 5 MB: nothing shown');
});
