import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecentFolders } from '../src/server/recentFolders.js';

const world = ({ sessions = [], projects = [], missing = [], never = [] } = {}) => {
  const chosen = [];
  return {
    chosen,
    rf: createRecentFolders({
      sessions: { list: async () => sessions },
      projects: { list: async () => projects },
      checkFolder: async (f) => (missing.includes(f) ? { ok: false } : { ok: true, folder: f }),
      neverBrowse: async (f) => never.includes(f),
      chooseFolder: async (f) => { chosen.push(f); return true; },
      dataDir: 'D:\\data',
    }),
  };
};

test('earlier folders: newest first, at most five, no repeats, none that are gone or that the picker refuses, no private chats', async () => {
  const s = (folder, at, extra = {}) => ({ folder, updatedAt: at, ...extra });
  const { rf } = world({
    sessions: [s('C:\\a', '2026-01-01'), s('C:\\b', '2026-01-06'), s('C:\\gone', '2026-01-07'), s('C:\\secret', '2026-01-08'), s('C:\\priv', '2026-01-09', { incognito: true }),
      s('C:\\A', '2026-01-02'), s('C:\\c', '2026-01-03'), s('C:\\d', '2026-01-04'), s('C:\\e', '2026-01-05'), s(null, '2026-01-10')],
    projects: [{ folder: 'C:\\p', updatedAt: '2026-01-11' }],
    missing: ['C:\\gone'], never: ['C:\\secret'],
  });
  const list = await rf.list();
  assert.deepEqual(list.map((x) => x.folder), ['C:\\p', 'C:\\b', 'C:\\e', 'C:\\d', 'C:\\c']);
  assert.ok(list.every((x) => x.ref && x.name));
});

test('choosing one: only a ref from the last list; it is checked again and marked chosen like a picked folder', async () => {
  const w = world({ sessions: [{ folder: 'C:\\a', updatedAt: '2026-01-01' }] });
  assert.deepEqual(await w.rf.pick('made-up'), { ok: false, reason: 'That folder is no longer in the list.' });
  assert.deepEqual(await w.rf.pick({ folder: 'C:\\a' }), { ok: false, reason: 'That folder is no longer in the list.' });
  const [row] = await w.rf.list();
  assert.deepEqual(await w.rf.pick(row.ref), { ok: true, folder: 'C:\\a' });
  assert.deepEqual(w.chosen, ['C:\\a']);
  assert.equal((await w.rf.list())[0].ref, row.ref, 'the same folder keeps its ref from list to list');
});

test('a folder that was removed after it was listed is refused at the pick', async () => {
  const missing = [];
  const rf = createRecentFolders({ sessions: { list: async () => [{ folder: 'C:\\a', updatedAt: '1' }] }, projects: { list: async () => [] },
    checkFolder: async (f) => (missing.includes(f) ? { ok: false } : { ok: true, folder: f }), neverBrowse: async () => false, chooseFolder: async () => true, dataDir: 'D:\\d' });
  const [row] = await rf.list();
  missing.push('C:\\a');
  assert.equal((await rf.pick(row.ref)).ok, false);
});

test('the routes: a device is refused first, the pick is the main process only, the page is never given a path to name', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  const block = /\/api\/folders\/recent'[\s\S]*?SEARCH-PC/.exec(app)?.[0] ?? '';
  assert.ok(block.indexOf('bunnyDevice') > -1 && block.indexOf('bunnyDevice') < block.indexOf('recentFolders.list'), 'a device is refused before the list');
  assert.match(block, /recent-pick[\s\S]*adminOk/);
  const main = await readFile(new URL('../electron/main.js', import.meta.url), 'utf8');
  assert.match(main, /ipcMain\.handle\('folder:pickRecent'[\s\S]*mainFrameOnly\(event\)/);
  const only = await readFile(new URL('../src/shared/windowOnly.js', import.meta.url), 'utf8');
  assert.match(only, /api\/folders\/recent-pick/);
});

test('a ref from an earlier list is void once the folder has left the list', async () => {
  const rows = [{ folder: 'C:\\a', updatedAt: '1' }];
  const rf = createRecentFolders({ sessions: { list: async () => rows }, projects: { list: async () => [] }, checkFolder: async (f) => ({ ok: true, folder: f }), neverBrowse: async () => false, chooseFolder: async () => true, dataDir: 'D:\\d' });
  const [row] = await rf.list();
  rows.length = 0;
  await rf.list();
  assert.equal((await rf.pick(row.ref)).ok, false);
});
