import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createScheduleStore } from '../src/server/scheduler.js';

test('a run keeps the id of its chat, and a later run that made none drops it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-sch-chat-'));
  try {
    const store = createScheduleStore({ file: join(dir, 's.json') });
    const { id } = await store.add({ name: 'a', prompt: 'b' });
    assert.equal((await store.markRun(id, 'done', { session: 'chat-1' })).lastSession, 'chat-1');
    assert.equal('lastSession' in (await store.markRun(id, 'failed: no model', { ok: false })), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
