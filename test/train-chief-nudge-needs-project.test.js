import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkWorthAsking } from '../src/server/checkNeeded.js';

function folder(t, files = [], dirs = []) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-chief-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of files) writeFileSync(join(root, f), 'x');
  for (const d of dirs) mkdirSync(join(root, d));
  return root;
}

test('only documents written in a folder with no project: check not worth asking', (t) => {
  const root = folder(t, ['index.html', 'app.js']);
  assert.equal(checkWorthAsking({ written: ['out/audit.md', 'notes.txt', 'out/table.csv', 'brief.docx'], root }), false);
});

test('code written: check stays whatever the folder holds', (t) => {
  const root = folder(t);
  for (const p of ['app.js', 'src/a.py', 'index.html', 'style.css', 'data.json', 'run.ps1', 'Makefile', '']) {
    assert.equal(checkWorthAsking({ written: ['out/a.md', p], root }), true, p);
  }
});

test('folder with a project or tests: check stays even for a document', (t) => {
  for (const [files, dirs] of [[['package.json'], []], [['pyproject.toml'], []], [['App.csproj'], []], [[], ['tests']], [[], ['test']], [['go.mod'], []]]) {
    assert.equal(checkWorthAsking({ written: ['README.md'], root: folder(t, files, dirs) }), true, files.concat(dirs).join());
  }
});

test('no folder known, or one that cannot be read: check stays', () => {
  assert.equal(checkWorthAsking({ written: ['a.md'], root: null }), true);
  assert.equal(checkWorthAsking({ written: ['a.md'], root: join(tmpdir(), 'bunny-chief-missing-folder') }), true);
  assert.equal(checkWorthAsking({ written: [], root: tmpdir() }), true);
});

test('empty written array: check stays (safe default)', (t) => {
  const root = folder(t, ['package.json']);
  assert.equal(checkWorthAsking({ written: [], root }), true);
});