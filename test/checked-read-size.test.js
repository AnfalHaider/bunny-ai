// A read with a highest size is decided by the size of the open file, so a file that grew since it was first asked about is refused before it is read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readChecked } from '../src/server/checkedFile.js';

test('a file larger when opened than when first asked is refused; without a highest size it is read as before', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-size-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'deck.pptx');
  await writeFile(file, 'x'.repeat(8));
  assert.equal((await stat(file)).size, 8);
  const allowed = () => appendFile(file, 'y'.repeat(8)); // grows after it is opened, before its size is taken
  await assert.rejects(readChecked(file, { allowed, max: 10 }), /too large to read/);
  assert.equal((await readChecked(file, { allowed: () => {}, max: 100 })).length, 16);
  assert.equal((await readChecked(file, { allowed: () => {} })).length, 16);
});

test('documents are read with the 100 MB limit', async () => {
  const workspace = await readFile(new URL('../src/server/workspace.js', import.meta.url), 'utf8');
  assert.ok(workspace.includes('readDocument(await bytesOf(abs, { reading: true, max: ZIP_LIMITS.file })'));
});
