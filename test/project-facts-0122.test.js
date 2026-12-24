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
  return { chatId: 'c-facts', root: dir, canReadFile: () => true, typed: ['Write tests.'], state: { tasks: [] } };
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
  const cjs = await project(t, { name: 'x', type: 'commonjs', scripts: { test: 'jest' } });
  assert.match(wrote(cjs, 'src/a.js', "import fs from 'fs';\nexport const a = 1;\n"), /CommonJS.*has "type": "commonjs".*\.mjs.*"jest"/s);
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
  const ctx = await project(t, { type: 'module' }, { 'sub/package.json': JSON.stringify({ type: 'commonjs', scripts: { test: 'mocha' } }) });
  assert.match(wrote(ctx, 'sub/x.js', "import a from 'a';\n"), /sub\/package\.json has "type": "commonjs".*\.mjs.*"mocha"/s);
  assert.equal(afterTool({ ...ctx, root: null }, 'write_file', { path: 'a.js', content: "import a from 'a';" }, 'Wrote a.js'), undefined);
  assert.equal(wrote(ctx, '../outside.js', "const x = require('x');"), undefined, 'a path that climbs out is never read');
});

test('Tech Lead: a write to a package.json drops the cached facts, so the next note uses the new ones', async (t) => {
  const ctx = await project(t, { type: 'commonjs', scripts: { test: 'jest' } });
  assert.match(wrote(ctx, 'a.js', "import x from 'x';\n"), /CommonJS.*"jest"/s, 'the first read of package.json');
  await writeFile(join(ctx.root, 'package.json'), JSON.stringify({ type: 'module', scripts: { test: 'node --test' } }));
  wrote(ctx, 'package.json', '{"type":"module"}'); // the write itself
  assert.equal(wrote(ctx, 'b.js', "import x from 'x';\n"), undefined, 'after the package.json write the project is ESM: ESM text fits');
  assert.match(wrote(ctx, 'c.js', "const x = require('x');\n"), /ES module.*"node --test"/s, 'and the note uses the new test command');
});

test('Tech Lead: createRequire in the text means require is available: no note', async (t) => {
  const ctx = await project(t, ESM);
  assert.equal(wrote(ctx, 'a.js', "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\nconst x = require('x');\n"), undefined);
  assert.equal(wrote(ctx, 'b.js', "const require = createRequire(import.meta.url);\nrequire('y');\n"), undefined);
});

test('Tech Lead: a file of 50,000 blank lines (then an import) is judged fast, in linear time', async (t) => {
  const ctx = await project(t, { type: 'commonjs', scripts: {} });
  const text = `${'\n'.repeat(50000)}  \n${' \t'.repeat(20000)}\nexport const a = 1;\n`;
  const t0 = Date.now(); const n = wrote(ctx, 'big.js', text); const ms = Date.now() - t0;
  assert.match(n, /CommonJS/, 'and the answer is still right');
  assert.ok(ms < 500, `took ${ms} ms`);
  const blanks = `${'\n'.repeat(50000)}const x = 1;\n`; const t1 = Date.now(); wrote(ctx, 'big2.js', blanks); assert.ok(Date.now() - t1 < 500);
});

test('Chief: a package.json with no "type" is NOT proof that import fails (Next.js-like project: import in a .js file, no note)', async (t) => {
  const next = await project(t, { name: 'site', private: true, scripts: { dev: 'next dev', build: 'next build', test: 'jest' }, dependencies: { next: '14.0.0', react: '18.2.0' } });
  assert.equal(wrote(next, 'app/page.js', "import React from 'react';\nexport default function Page() { return null; }\n"), undefined);
  assert.equal(wrote(next, 'lib/util.js', "export const a = 1;\n"), undefined);
  const plain = await project(t, { name: 'x', scripts: { test: 'node --test' } });
  assert.equal(wrote(plain, 'src/a.js', "import fs from 'fs';\nexport const a = 1;\n"), undefined, 'no "type" at all: nothing is said about import (current Node detects ES syntax itself)');
});

test('Chief: a bundler or framework (a dependency, or a build script) silences both halves for .js files; "type": "commonjs" says so in so many words', async (t) => {
  for (const pkg of [{ type: 'commonjs', dependencies: { vite: '5' } }, { type: 'commonjs', devDependencies: { webpack: '5' } }, { type: 'commonjs', dependencies: { vue: '3' } }, { type: 'commonjs', dependencies: { svelte: '4' } }, { type: 'commonjs', dependencies: { react: '18' } }, { type: 'commonjs', scripts: { build: 'tsc' } }]) {
    assert.equal(wrote(await project(t, pkg), 'src/a.js', "import a from 'a';\nexport const b = 1;\n"), undefined, JSON.stringify(pkg));
  }
  assert.equal(wrote(await project(t, { type: 'module', dependencies: { vite: '5' } }), 'src/a.js', "const x = require('x');\nmodule.exports = x;\n"), undefined, 'the ES module half: a .js file that a bundler checks');
  assert.match(wrote(await project(t, { type: 'module', dependencies: { vite: '5' } }), 'src/b.mjs', "const x = require('x');\n"), /\.mjs file/, 'a .mjs file is still an ES module');
  assert.match(wrote(await project(t, { type: 'commonjs' }), 'src/a.js', "import a from 'a';\nexport const b = 1;\n"), /CommonJS.*"type": "commonjs"/s, 'written in so many words, no bundler: the note');
});

test('Chief: the first-test-file note states the module type only when "type" is written, the test command when there is one, nothing when neither', async (t) => {
  const none = await project(t, { name: 'x' });
  assert.equal(wrote(none, 'out/a.test.js', "import test from 'node:test';\n"), undefined, 'neither type nor test command: nothing');
  const cmdOnly = await project(t, { scripts: { test: 'node --test' } });
  const n1 = wrote(cmdOnly, 'out/a.test.js', "import test from 'node:test';\n");
  assert.match(n1, /test command is "node --test"/); assert.doesNotMatch(n1, /CommonJS|ES module|"type"/);
  const typeOnly = await project(t, { type: 'module' });
  const n2 = wrote(typeOnly, 'out/a.test.js', "import test from 'node:test';\n");
  assert.match(n2, /"type": "module", so \.js files are ES modules/); assert.doesNotMatch(n2, /test command/);
  const cj = await project(t, { type: 'commonjs', scripts: { test: 'mocha' } });
  assert.match(wrote(cj, 'test/a.test.js', "const t = require('node:test');\n"), /"type": "commonjs", so \.js files are CommonJS.*"mocha"/s);
});

test('Tech Lead: jest, @babel/core, ts-node, tsx, bun and @types/bun make a .js file quiet (they transform it or allow require in an ES module)', async (t) => {
  for (const dep of ['jest', '@babel/core', 'ts-node', 'tsx', 'bun', '@types/bun']) {
    assert.equal(wrote(await project(t, { type: 'module', devDependencies: { [dep]: '1' } }), 'src/a.js', "const x = require('x');\nmodule.exports = x;\n"), undefined, `${dep}: ES module half`);
    assert.equal(wrote(await project(t, { type: 'commonjs', devDependencies: { [dep]: '1' } }), 'src/a.js', "import a from 'a';\nexport const b = 1;\n"), undefined, `${dep}: CommonJS half`);
  }
  assert.match(wrote(await project(t, { type: 'module', devDependencies: { jest: '1' } }), 'src/b.mjs', "const x = require('x');\n"), /\.mjs file/, 'a .mjs file keeps its note');
});

test('Tech Lead: require( in a comment is not CommonJS; module.exports counts only when assigned; "typeof module" code is not judged', async (t) => {
  const esm = await project(t, ESM);
  assert.equal(wrote(esm, 'a.js', "// old: const x = require('x');\n/* const y = require('y');\n   module.exports = y; */\nimport z from 'z';\nexport const a = z;\n"), undefined, 'comments only');
  assert.equal(wrote(esm, 'b.js', "// require('x') was here\nconst a = 1;\n"), undefined, 'a comment line only, no real require');
  assert.equal(wrote(esm, 'c.js', "console.log(module.exports);\nconst a = 1;\n"), undefined, 'module.exports read, not assigned');
  assert.equal(wrote(esm, 'd.js', "const a = 1;\nif (typeof module !== 'undefined' && module.exports) { module.exports = a; }\nelse { window.a = a; }\n"), undefined, 'written for the browser and Node');
  assert.equal(wrote(esm, 'e.js', "if (typeof module === 'object') module.exports = { a: 1 };\nconst r = require('x');\n"), undefined, 'a typeof module guard: not judged');
  assert.match(wrote(esm, 'f.js', "const x = require('x');\n"), /ES module/, 'a real require is still noted');
  assert.match(wrote(esm, 'g.js', "const a = 1;\nmodule.exports = a;\n"), /ES module/, 'an assigned module.exports is still noted');
  assert.match(wrote(esm, 'h.js', "// note\nconst a = require('a');\n"), /ES module/, 'a comment line above a real require');
  const t0 = Date.now(); wrote(esm, 'big.js', `/*${'x'.repeat(100000)}\nconst a = 1;\n`); assert.ok(Date.now() - t0 < 500, 'one unterminated block comment of 100,000 characters is linear');
});

test('a refused write gets no note, and the note joins the other notes in one result', async (t) => {
  const ctx = await project(t, ESM);
  assert.equal(afterTool(ctx, 'write_file', { path: 'a.js', content: "require('x')" }, 'ERROR: that file is protected'), undefined);
  ctx.typed = ['put the rules in rules.md and write a test'];
  const n = afterTool(ctx, 'edit_file', { path: 'a.test.js', old_text: 'x', new_text: "const a = require('a');" }, 'Edited a.test.js');
  assert.match(n, /ES module/);
});
