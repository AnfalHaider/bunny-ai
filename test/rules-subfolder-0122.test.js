// v0.1.22: the rules-file note is decided by the file's own name, at any depth. Still only a note, and only when the person wants rules Bunny itself follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterTool } from '../src/server/harness/afterTool.js';

const ctx = (typed) => ({ chatId: 'c-rules', root: null, typed: [typed], state: { tasks: [] } });
const WANT = 'Set up this repo for me: put the rules from rules-source.md into a rules file in the repo.';
const wrote = (c, path, name = 'write_file') => afterTool(c, name, { path, content: '1. a\n2. b' }, `Wrote ${path} (2 lines)`);

test('a rules file at the top of the folder: the note as before, with no mention of a subfolder', () => {
  const n = wrote(ctx(WANT), 'rules.md');
  assert.match(n, /AGENTS\.md at the top of the folder, so rules\.md is not read by itself/);
  assert.doesNotMatch(n, /not from inside/);
});

test('a rules file in a subfolder gets the note, which says AGENTS.md belongs at the top, not inside that folder', () => {
  for (const p of ['repo/rules.md', 'repo/rules.txt', 'docs/team-conventions.md', 'a/b/Project-Rules.MD']) {
    const n = wrote(ctx(WANT), p);
    assert.match(n, new RegExp(`AGENTS\\.md at the top of the folder \\(not from inside ${p.split('/').slice(0, -1).join('/')}/\\), so ${p.replace(/[.]/g, '\\.')} is not read by itself`), p);
    assert.match(n, /put them in AGENTS\.md too/);
  }
});

test('names that are not rules files, reads, refused writes, and a person who did not ask for rules for Bunny: no note', () => {
  assert.equal(wrote(ctx(WANT), 'repo/rules-source.md'), undefined, 'a name that only starts like one');
  assert.equal(wrote(ctx(WANT), 'repo/notes.md'), undefined);
  assert.equal(wrote(ctx(WANT), 'repo/AGENTS.md'), undefined, 'AGENTS.md itself needs no note');
  assert.equal(afterTool(ctx(WANT), 'read_file', { path: 'repo/rules.md' }, '1: a'), undefined, 'a read is not a write');
  assert.equal(wrote(ctx('Write down the football league fixtures.'), 'repo/rules.md'), undefined, 'not rules for Bunny to follow');
  assert.equal(afterTool(ctx(WANT), 'write_file', { path: 'repo/rules.md', content: 'x' }, 'ERROR: that file is protected'), undefined, 'a refused write');
});

test('edit_file and append_file on a rules file in a subfolder are noted too', () => {
  assert.match(wrote(ctx(WANT), 'repo/rules.md', 'edit_file'), /not from inside repo\//);
  assert.match(wrote(ctx(WANT), 'repo/rules.md', 'append_file'), /not from inside repo\//);
});
