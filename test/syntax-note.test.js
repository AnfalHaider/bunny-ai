/** A write that leaves a .js or .json file unreadable says so. The file is checked, never run. Invented files only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function world(t, files = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-syntax-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [name, body] of Object.entries(files)) await writeFile(join(dir, name), body);
  return { dir, ws: createWorkspace(dir) };
}
const NOTE = /does not parse as (JavaScript|JSON)/;

test('a broken new .js, .mjs or .json file is named as broken, with the line', async (t) => {
  const { ws } = await world(t);
  assert.match(await ws.run('write_file', { path: 'a.js', content: 'const a = 1;\nconst b = (;\n' }), /does not parse as JavaScript \(line 2: /);
  assert.match(await ws.run('write_file', { path: 'b.mjs', content: 'export const = 1;\n' }), NOTE);
  assert.match(await ws.run('write_file', { path: 'c.json', content: '{"a": 1,}\n' }), /does not parse as JSON/);
});

test('good files of every kind get no note: modules, scripts, a top-level return, a hashbang, JSON with a mark', async (t) => {
  const { ws } = await world(t);
  for (const [path, content] of [['m.js', 'import a from "b";\nexport default await a();\n'], ['s.js', '#!/usr/bin/env node\nif (!x) return;\nwith (x) {}\n'], ['c.cjs', 'module.exports = 1;\n'],
    ['d.json', '\uFEFF{"a":1}'], ['tsconfig.json', '{ // comment\n}'], ['e.json', ''], ['n.txt', '(((']]) {
    assert.doesNotMatch(await ws.run('write_file', { path, content }), NOTE, path);
  }
});

test('edit, multi_edit and append say when they break a file that was fine, and not when it was already unreadable', async (t) => {
  const { ws } = await world(t, { 'a.js': 'const a = 1;\n', 'j.js': 'const v = <div/>;\n', 'b.json': '{"a":1}\n', 'm.js': 'let q = 2;\n' });
  assert.match(await ws.run('edit_file', { path: 'a.js', old_text: '= 1;', new_text: '= (1;' }), NOTE);
  assert.doesNotMatch(await ws.run('edit_file', { path: 'j.js', old_text: 'div', new_text: 'span' }), NOTE);
  assert.match(await ws.run('multi_edit', { path: 'b.json', edits: [{ old_text: '1}', new_text: '1,}' }] }), NOTE);
  assert.match(await ws.run('append_file', { path: 'm.js', text: 'function (' }), NOTE);
});

test('the check never runs the file', async (t) => {
  const { dir, ws } = await world(t);
  const mark = join(dir, 'ran');
  await ws.run('write_file', { path: 'r.js', content: `require('fs').writeFileSync(${JSON.stringify(mark)}, 'x');\n` });
  await ws.run('write_file', { path: 'r.mjs', content: `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(mark)}, 'x');\n` });
  await assert.rejects(access(mark));
});
