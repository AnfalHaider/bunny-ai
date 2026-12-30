/** edit_file: repeats written with curly quotes or trailing spaces, overlapping repeats, and edits that change nothing. Invented files only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function edit(t, body, args) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-match-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  await writeFile(join(dir, 'a.txt'), body);
  const said = await createWorkspace(dir).run('edit_file', { path: 'a.txt', ...args }).then((r) => String(r), (e) => e.message);
  return { said, now: await readFile(join(dir, 'a.txt'), 'utf8') };
}

test('replace all finds every repeat written with curly quotes', async (t) => {
  const r = await edit(t, 'say “hi”\nx\nsay “hi”\n', { old_text: 'say "hi"', new_text: 'say "yo"', replace_all: true });
  assert.equal(r.now, 'say "yo"\nx\nsay "yo"\n', r.said);
});

test('replace all also changes a repeat whose lines end in spaces', async (t) => {
  const r = await edit(t, 'if (a) {\n  go();\n}\nif (a) {   \n  go();\n}\n', { old_text: 'if (a) {\n  go();', new_text: 'if (b) {\n  go();', replace_all: true });
  assert.equal(r.now, 'if (b) {\n  go();\n}\nif (b) {\n  go();\n}\n', r.said);
});

test('overlapping repeats are not taken for one', async (t) => {
  const r = await edit(t, 'xaaax\n', { old_text: 'aa', new_text: 'b' });
  assert.match(r.said, /appears 2 times/);
  assert.equal(r.now, 'xaaax\n');
});

test('an edit whose two texts are the same says nothing changed', async (t) => {
  const r = await edit(t, 'one\n', { old_text: 'one', new_text: 'one' });
  assert.match(r.said, /old_text and new_text are the same, so nothing was changed/);
});
