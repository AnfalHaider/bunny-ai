// F9: messages and tokens per day of this PC's calendar, 90 days, with the day counting began.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUsageStore } from '../src/server/usage.js';

async function store(t, at) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-usage-days-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const clock = { at };
  const file = join(dir, 'usage.json');
  return { file, clock, dir, usage: createUsageStore({ file, now: () => clock.at }) };
}
const say = (usage) => usage.record({ providerId: 'p', messages: [{ content: 'hello' }] });

test('two sides of midnight are two days, and the provider list holds only providers', async (t) => {
  const s = await store(t, new Date(2026, 11, 26, 23, 59));
  await say(s.usage);
  s.clock.at = new Date(2026, 11, 27, 0, 1);
  await say(s.usage);
  const { days, since } = await s.usage.days();
  assert.equal(since, '2026-12-26');
  assert.deepEqual(Object.keys(days), ['2026-12-26', '2026-12-27']);
  assert.equal(days['2026-12-27'].messages, 1);
  assert.equal(days['2026-12-27'].tokens, (await s.usage.total()) / 2);
  assert.deepEqual((await s.usage.list()).map((r) => r.providerId), ['p']);
});

test('an old usage file without days counts from the first load, and a damaged days file starts empty', async (t) => {
  const s = await store(t, new Date(2026, 11, 27));
  await writeFile(s.file, JSON.stringify({ p: { messages: 9, tokens: 90, sessions: 1, models: {}, lastUsed: null } }));
  const old = createUsageStore({ file: s.file, now: () => new Date(2026, 11, 27) });
  assert.deepEqual(await old.days(), { days: {}, since: '2026-12-27' });
  assert.equal(await old.total(), 90);
  await writeFile(join(s.dir, 'usage-days.json'), '{ not json');
  const damaged = createUsageStore({ file: s.file, now: () => new Date(2026, 11, 28) });
  assert.deepEqual(await damaged.days(), { days: {}, since: '2026-12-28' });
});

test('90 days are kept, and reset clears the days and counts again from today', async (t) => {
  const s = await store(t, new Date(2026, 0, 1));
  await say(s.usage);
  s.clock.at = new Date(2026, 2, 31); // the 90th day, counting the first
  await say(s.usage);
  assert.ok((await s.usage.days()).days['2026-01-01']);
  s.clock.at = new Date(2026, 3, 1);
  await say(s.usage);
  assert.equal((await s.usage.days()).days['2026-01-01'], undefined);
  await s.usage.reset();
  assert.deepEqual(await s.usage.days(), { days: {}, since: '2026-04-01' });
  assert.deepEqual(JSON.parse(await readFile(join(s.dir, 'usage-days.json'), 'utf8')), { since: '2026-04-01', days: {} });
});

test('a day entry that is not two numbers is dropped, and counting goes on', async (t) => {
  // its own folder: a store made before the file is written would write its own
  const dir = await mkdtemp(join(tmpdir(), 'bunny-usage-days-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'usage-days.json'), JSON.stringify({ since: '2026-12-25', days: { '2026-12-27': 7, '2026-12-26': { messages: 'x', tokens: 1 }, '2026-12-25': { messages: 1, tokens: 5 } } }));
  const usage = createUsageStore({ file: join(dir, 'usage.json'), now: () => new Date(2026, 11, 27) });
  await say(usage);
  const { days } = await usage.days();
  assert.deepEqual(Object.keys(days).sort(), ['2026-12-25', '2026-12-27']);
  assert.equal(days['2026-12-27'].messages, 1);
});
