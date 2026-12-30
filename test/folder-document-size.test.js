// A document in the chat's folder that is over the size limit is refused by its size, before it is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

test('a 101 MB document is not opened, and the words say why', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'bunny-big-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'deck.pptx'), '');
  await truncate(join(root, 'deck.pptx'), 101 * 1024 * 1024);
  const workspace = createWorkspace(root);
  const answer = await workspace.run('read_file', { path: 'deck.pptx' }).then(String, (err) => err.message);
  assert.match(answer, /deck\.pptx is 101 MB, too large to read \(the limit is 100 MB\)/);
});
