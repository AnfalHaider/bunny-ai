/**
 * One bad entry in a list does not empty it: a copy of the file is kept first, the sound entries go on, and how many were left out is said.
 * Every file here is in a temp folder of its own.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as realFs from 'node:fs/promises';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createMemoryStore } from '../src/server/memory.js';
import { createProjectStore } from '../src/server/projects.js';
import { createSkillStore } from '../src/server/skills.js';
import { createScheduleStore } from '../src/server/scheduler.js';
import { createMcpStore } from '../src/server/mcpStore.js';
import { t } from '../src/ui/i18n.js';

globalThis.window = { matchMedia: undefined }; // the page's modules look for a window as they load
const { noticeCards } = await import('../src/ui/store-notices.js');

const sound = [{ id: 'a', name: 'alpha', text: 'alpha' }, { id: 'b', name: 'beta', text: 'beta' }];
const MIXED = JSON.stringify([sound[0], 'not an entry', sound[1]]);

const STORES = [
  { name: 'memory', file: 'memory.json', make: createMemoryStore },
  { name: 'projects', file: 'projects.json', make: createProjectStore },
  { name: 'skills', file: 'skills.json', make: createSkillStore },
  { name: 'schedules', file: 'schedules.json', make: createScheduleStore },
  { name: 'connectors', file: 'mcp.json', make: createMcpStore },
];

async function folder(t2) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-entry-'));
  t2.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}
const copies = async (dir, file) => (await readdir(dir)).filter((n) => n.startsWith(`${file}.unreadable-`));

for (const { name, file, make } of STORES) {
  test(`${name}: the sound entries stay, the file is copied first, and the count is told`, async (t2) => {
    const dir = await folder(t2);
    await writeFile(join(dir, file), MIXED);
    const said = [];
    const store = make({ file: join(dir, file), onDamaged: (info) => said.push(info) });
    assert.equal((await store.list()).length, 2);
    const kept = await copies(dir, file);
    assert.equal(kept.length, 1);
    assert.equal(await readFile(join(dir, kept[0]), 'utf8'), MIXED);
    assert.deepEqual(JSON.parse(await readFile(join(dir, file), 'utf8')).map((e) => e.id), ['a', 'b']);
    assert.deepEqual([said.length, said[0].left, said[0].of, said[0].setAside], [1, 1, 3, kept[0]]);
  });

  test(`${name}: when the copy cannot be written, nothing is written at all`, async (t2) => {
    const dir = await folder(t2);
    await writeFile(join(dir, file), MIXED);
    const fs = { ...realFs, open: async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } };
    await assert.rejects(make({ file: join(dir, file), fs }).list(), { code: 'ENOSPC' });
    assert.equal(await readFile(join(dir, file), 'utf8'), MIXED);
    assert.deepEqual(await copies(dir, file), []);
  });
}

test('the card says how many could not be read, and never folds that into "set aside"', () => {
  const part = { what: 'memory', setAside: 'memory.json.unreadable-x', left: 3, of: 100 };
  const whole = (what) => ({ what, setAside: `${what}.x` });
  const [card] = noticeCards([part], (key) => t(key, 'en'));
  assert.equal(card.title, 'Some of your saved memories could not be read');
  assert.equal(card.body, "3 of your 100 saved memories could not be read. The rest are here. The old file is kept in Bunny's data folder as");
  assert.equal(noticeCards([part, whole('projects'), whole('skills')], (key) => t(key, 'en')).length, 3);
  for (const code of ['es', 'fr', 'ar']) {
    for (const what of ['memory', 'projects', 'skills', 'schedules', 'connectors', 'model folders']) {
      const [one] = noticeCards([{ ...part, what }], (key) => { const text = t(key, code); assert.notEqual(text, key, `${code} ${key}`); return text; });
      assert.ok(one.title && one.body.includes('100'));
    }
  }
});

test('the Windows login setting is only touched when the person changes it', async () => {
  const main = await readFile(new URL('../electron/main.js', import.meta.url), 'utf8');
  const calls = main.split('\n').filter((line) => line.includes('setLoginItemSettings'));
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^\s*if \('launchAtLogin' in patch\) /);
});
