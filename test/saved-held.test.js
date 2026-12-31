/**
 * A saved file that cannot be opened does not stop Bunny or a reply, and nothing is written over it.
 * A folder standing where the file belongs cannot be opened as one. Every path here is in a temp folder of its own.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { startApp, connectProvider, json, post } from './helpers.js';

async function profile(t, held) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-held-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false }));
  for (const name of held) await mkdir(join(dir, name));
  return dir;
}

test('Bunny starts when local-models.json cannot be opened, and leaves it alone', async (t) => {
  const dir = await profile(t, ['local-models.json']);
  const { base } = await startApp(t, { dataDir: dir });
  assert.equal((await json(base, '/api/sessions')).status, 200);
  assert.ok((await stat(join(dir, 'local-models.json'))).isDirectory());
  assert.deepEqual((await readdir(dir)).filter((n) => n.startsWith('local-models.json.')), []);
});

test('the real local models do not throw at start over a held file', async (t) => {
  const dir = await profile(t, ['local-models.json']);
  const local = createRealLocalModels({ dataDir: dir });
  await local.refreshReady();
  assert.equal(local.hasReady(), false);
});

test('a reply still runs when skills.json and mcp.json cannot be opened', async (t) => {
  const dir = await profile(t, ['skills.json', 'mcp.json']);
  const { base } = await startApp(t, { dataDir: dir });
  const model = await connectProvider(base);
  const chat = (await post(base, '/api/sessions', { providerId: 'anthropic', model })).body;
  const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'hi' }),
  });
  const text = await res.text();
  assert.match(text, /event: done/);
  assert.ok((await stat(join(dir, 'skills.json'))).isDirectory());
});
