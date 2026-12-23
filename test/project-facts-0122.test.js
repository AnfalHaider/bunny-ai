// v0.1.22: project facts at a code write. A note (never a refusal) only when the text and package.json really disagree, or once for the first test file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterTool } from '../src/server/harness/afterTool.js';

async function project(t, pkg, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-facts-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  if (pkg) await writeFile(join(dir, 'package.json'), JSON.stringify(pkg));
  for (const [n, c] of Object.entries(extra)) { await mkdir(join(dir, n, '..'), { recursive: true }); await writeFile(join(dir, n), c); }
  return { chatId: 'c-facts', root: dir, typed: ['Write tests.'], state: { tasks: [] } };
}
const wrote = (ctx, path, content, name = 'write_file') => afterTool(ctx, name, { path, content }, `Wrote ${path} (3 lines)`);
const ESM = { type: 'module', scripts: { test: 'node --test' } };

test('CommonJS text in an ES-module project: a note with the fact and the test command, not a refusal', async (t) => {
  const ctx = await project(t, ESM);
  const n = wrote(ctx, 'out/fare.spec.test.js', "const assert = require('assert');\nassert.ok(true);\n");
  assert.match(n, /ES module/);
  assert.match(n, /"type": "module"/);
  assert.match(n, /require and module\.exports are not defined/);
  assert.match(n, /\.cjs/);
  assert.match(n, /Its test command is "node --test"/);
  assert.doesNotMatch(n, /one assertion|each case|you must|always/i, 'facts, not a style');
});

test('ES-module text in a CommonJS project, and in a project with no package.json', async (t) => {
  const cjs = await project(t, { name: 'x', scripts: { test: 'jest' } });
  assert.match(wrote(cjs, 'src/a.js', "import fs from 'fs';\nexport const a = 1;\n"), /CommonJS.*no "type": "module".*\.mjs.*"jest"/s);
  const none = await project(t, null);
  assert.equal(wrote(none, 'a.js', "import fs from 'fs';\n"), undefined, 'no package.json: nothing to say');
});

test('text that fits the project gets no note (a .cjs or .mjs name is judged by its own name)', async (t) => {
  const ctx = await project(t, ESM);
  assert.equal(wrote(ctx, 'src/a.js', "import fs from 'fs';\nexport const a = 1;\n"), undefined, 'ESM text in an ESM project');
  assert.equal(wrote(ctx, 'src/b.cjs', "const x = require('x');\nmodule.exports = x;\n"), undefined, 'a .cjs file may use require');
  assert.match(wrote(ctx, 'src/c.mjs', "const x = require('x');\n"), /\.mjs file/, 'a .mjs file is ESM whatever package.json says');
  const cjs = await project(t, { scripts: {} });
  assert.equal(wrote(cjs, 'src/a.js', "const x = require('x');\nmodule.exports = x;\n"), undefined, 'CJS text in a CJS project');
  assert.equal(wrote(ctx, 'src/d.js', "import('x').then(() => {});\nconst r = createRequire(import.meta.url);\n"), undefined, 'dynamic import() and createRequire are not require()');
  assert.equal(wrote(ctx, 'notes.md', "require('x')"), undefined, 'not a code file');
});

test('the first test file gets the facts once; the second does not; a disagreement is noted every time', async (t) => {
  const ctx = await project(t, ESM);
  const first = wrote(ctx, 'out/a.test.js', "import test from 'node:test';\ntest('x', () => {});\n");
  assert.match(first, /has "type": "module", so \.js files are ES modules\. Its test command is "node --test"/);
  assert.equal(wrote(ctx, 'out/b.test.js', "import test from 'node:test';\n"), undefined, 'once');
  assert.match(wrote(ctx, 'out/c.test.js', "const a = require('assert');\n"), /require and module\.exports are not defined/, 'a disagreement is noted although the facts were given');
  assert.match(wrote(ctx, 'out/c.test.js', "const a = require('assert');\n"), /not defined/, 'and again on a rewrite that still disagrees');
});

test('a package.json in a subfolder wins over the top one; a file outside any package.json says nothing; no folder, no note', async (t) => {
  const ctx = await project(t, { type: 'module' }, { 'sub/package.json': JSON.stringify({ scripts: { test: 'mocha' } }) });
  assert.match(wrote(ctx, 'sub/x.js', "import a from 'a';\n"), /sub\/package\.json has no "type": "module".*\.mjs.*"mocha"/s);
  assert.equal(afterTool({ ...ctx, root: null }, 'write_file', { path: 'a.js', content: "import a from 'a';" }, 'Wrote a.js'), undefined);
  assert.equal(wrote(ctx, '../outside.js', "const x = require('x');"), undefined, 'a path that climbs out is never read');
});

test('a refused write gets no note, and the note joins the other notes in one result', async (t) => {
  const ctx = await project(t, ESM);
  assert.equal(afterTool(ctx, 'write_file', { path: 'a.js', content: "require('x')" }, 'ERROR: that file is protected'), undefined);
  ctx.typed = ['put the rules in rules.md and write a test'];
  const n = afterTool(ctx, 'edit_file', { path: 'a.test.js', old_text: 'x', new_text: "const a = require('a');" }, 'Edited a.test.js');
  assert.match(n, /ES module/);
});
