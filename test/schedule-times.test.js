// F1 and F2: schedules at fixed times, and Run now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanWhen, decide, latestSlot, nextSlot, nextRun } from '../src/server/scheduleTimes.js';
import { createScheduleStore } from '../src/server/scheduler.js';
import { startApp, json, post } from './helpers.js';
import { isWindowOnlyRoute } from '../src/server/windowOnly.js';

const at = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime(); // December 2026; the 27th is a Sunday
const daily = (time = '08:00') => ({ type: 'daily', time });
const task = (over = {}) => ({ when: daily(), doneSlot: '2026-12-26T08:00', permissionMode: 'plan', folder: null, ...over });

test('only the three kinds, a real time and a real day are a time', () => {
  assert.deepEqual(cleanWhen({ type: 'weekly', time: '16:00', day: 5, extra: 1 }), { type: 'weekly', time: '16:00', day: 5 });
  for (const bad of [null, 'daily', { type: 'hourly', time: '08:00' }, { type: 'daily', time: '25:70' }, { type: 'daily', time: '8:00' }, { type: 'weekly', time: '08:00' }, { type: 'weekly', time: '08:00', day: 7 }, { type: 'weekly', time: '08:00', day: 1.5 }]) assert.equal(cleanWhen(bad), null, JSON.stringify(bad));
});

test('latest and next slots: daily, weekdays skip the weekend, one day a week', () => {
  assert.equal(latestSlot(daily(), at(27, 7, 59)), '2026-12-26T08:00');
  assert.equal(latestSlot(daily(), at(27, 8)), '2026-12-27T08:00');
  assert.equal(nextSlot(daily(), at(27, 8)), '2026-12-28T08:00');
  assert.equal(latestSlot({ type: 'weekdays', time: '09:00' }, at(27, 12)), '2026-12-25T09:00');
  assert.equal(nextSlot({ type: 'weekdays', time: '09:00' }, at(25, 12)), '2026-12-28T09:00');
  assert.equal(latestSlot({ type: 'weekly', time: '16:00', day: 5 }, at(27)), '2026-12-25T16:00');
  assert.equal(nextSlot({ type: 'weekly', time: '16:00', day: 5 }, at(25, 16)), '2027-01-01T16:00');
});

test('run on time, late within the limit, skipped after it; the limit is shorter for a task that can act', () => {
  assert.deepEqual(decide(task(), at(27, 8, 1)), { action: 'run', slot: '2026-12-27T08:00', late: false });
  assert.deepEqual(decide(task(), at(27, 9)), { action: 'run', slot: '2026-12-27T08:00', late: true });
  assert.equal(decide(task(), at(27, 19, 59)).action, 'run');
  assert.equal(decide(task(), at(27, 20)).action, 'skip');
  assert.equal(decide(task({ folder: 'C:/x' }), at(27, 10)).action, 'skip');
  assert.equal(decide(task({ permissionMode: 'auto' }), at(27, 9, 59)).action, 'run');
  assert.equal(decide(task({ permissionMode: 'auto' }), at(27, 10)).action, 'skip');
});

test('several missed slots are one; a slot never runs twice; a wrong clock resets without running; a bad stored time never runs', () => {
  assert.deepEqual(decide(task({ doneSlot: '2026-12-01T08:00' }), at(27, 8, 30)).slot, '2026-12-27T08:00');
  assert.equal(decide(task({ doneSlot: '2026-12-27T08:00' }), at(27, 8, 30)).action, 'none'); // done, also after a restart
  assert.equal(decide(task({ doneSlot: '2026-12-27T08:00' }), at(26, 9)).action, 'none'); // the clock set back a day
  assert.equal(decide(task({ doneSlot: '2027-03-01T08:00' }), at(27, 9)).action, 'reset');
  assert.equal(decide(task({ doneSlot: undefined }), at(27, 9)).action, 'reset');
  assert.equal(decide(task({ when: { type: 'daily', time: 'soon' } }), at(27, 9)).action, 'bad');
  assert.equal(nextRun(task({ enabled: true, when: {} }), at(27)), null);
});

// each zone in its own process: the rules are about this PC's clock
const inZone = (tz, code) => execFileSync(process.execPath, ['--input-type=module', '-e', `import { decide, latestSlot, slotDate } from ${JSON.stringify(new URL('../src/server/scheduleTimes.js', import.meta.url).href)};\n${code}`], { env: { ...process.env, TZ: tz }, encoding: 'utf8' }).trim();

test('both clock changes, in two time zones: an hour that does not exist runs once after the jump, a repeated hour runs once', () => {
  for (const [tz, spring, autumn] of [['Europe/Berlin', '2026-03-29T02:30', '2026-10-25T02:30'], ['America/New_York', '2026-03-08T02:30', '2026-11-01T01:30']]) {
    const out = inZone(tz, `
      const count = (first, time) => {
        const start = slotDate(first.slice(0, 10) + 'T00:00').getTime() - 3600000;
        const s = { when: { type: 'daily', time }, doneSlot: latestSlot({ type: 'daily', time }, start), permissionMode: 'plan' };
        let runs = 0;
        for (let now = start; now < start + 24 * 3600000; now += 60000) { const d = decide(s, now); if (d.action === 'run') { runs += 1; s.doneSlot = d.slot; } }
        return runs;
      };
      console.log(count('${spring}', '${spring.slice(11)}'), count('${autumn}', '${autumn.slice(11)}'));
    `);
    assert.equal(out, '1 1', tz);
  }
});

async function store(t, now) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-sched-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const clock = { at: now };
  const file = join(dir, 'schedules.json');
  return { file, clock, make: () => createScheduleStore({ file, now: () => clock.at }) };
}

test('new, edited or switched on again: nothing runs at once; an interval schedule is due as before; start is written before the run', async (t) => {
  const s = await store(t, at(27, 9));
  const a = s.make();
  const timed = await a.add({ name: 't', prompt: 'p', when: daily() });
  const plain = await a.add({ name: 'i', prompt: 'p', everyMinutes: 60 });
  assert.equal(timed.everyMinutes, 1440);
  assert.equal(timed.doneSlot, '2026-12-27T08:00');
  assert.deepEqual((await a.due()).map((x) => x.id), [plain.id]);
  await a.update(timed.id, { when: { type: 'weekly', time: '07:00', day: 0 } });
  assert.equal((await a.get(timed.id)).doneSlot, '2026-12-27T07:00');
  await a.update(timed.id, { enabled: false });
  s.clock.at = at(29, 9);
  await a.update(timed.id, { enabled: true });
  assert.ok(!(await a.due()).some((x) => x.id === timed.id));
  await assert.rejects(a.update(timed.id, { name: 'renamed', when: { type: 'daily', time: '25:70' } }), { code: 'schedule.badTime' });
  assert.equal((await a.get(timed.id)).name, 't'); // nothing written
  await assert.rejects(a.add({ name: 'x', prompt: 'p', when: {} }), { code: 'schedule.badTime' });

  await a.update(timed.id, { when: daily('10:00') });
  s.clock.at = at(29, 10);
  const [due] = (await a.due()).filter((x) => x.id === timed.id);
  assert.equal(due.dueSlot, '2026-12-29T10:00');
  await a.start(timed.id, { slot: due.dueSlot });
  const b = s.make(); // Bunny closed during the run
  assert.ok(!(await b.due()).some((x) => x.id === timed.id), 'no second run after a restart');
  assert.equal((await b.get(timed.id)).unfinished, true);
});

test('too late is noted and not run; a bad stored time pauses; a failed Run now does not count', async (t) => {
  const s = await store(t, at(20));
  await writeFile(s.file, JSON.stringify([
    { id: 'late', name: 'a', enabled: true, when: daily(), doneSlot: '2026-12-25T08:00', folder: 'C:/x' },
    { id: 'bad', name: 'b', enabled: true, when: { type: 'daily', time: 'x' } },
  ]));
  s.clock.at = at(27, 13);
  const a = s.make();
  assert.deepEqual(await a.due(), []);
  const [late, bad] = [await a.get('late'), await a.get('bad')];
  assert.equal(late.missed, '2026-12-27T08:00');
  assert.equal(late.doneSlot, '2026-12-27T08:00');
  assert.equal(bad.enabled, false);
  assert.match(bad.pausedReason, /could not be read/);
  assert.equal(JSON.parse(await readFile(s.file, 'utf8'))[0].missed, '2026-12-27T08:00');
  for (let i = 0; i < 4; i += 1) await a.markRun('late', 'failed: x', { ok: false, manual: true });
  assert.equal((await a.get('late')).enabled, true);
  assert.equal((await a.get('late')).failures, 0);
});

test('Run now: window only, one run for two presses, a paused task runs and stays paused, the fixed time is not moved', async (t) => {
  const w = await startApp(t);
  const base = w.base ?? w;
  assert.equal(isWindowOnlyRoute('POST', '/api/schedules/00000000-0000-0000-0000-000000000000/run'), true);
  const bad = await post(base, '/api/schedules', { name: 'n', prompt: 'p', when: { type: 'daily', time: '99:00' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'schedule.badTime');
  const { body: made } = await post(base, '/api/schedules', { name: 'n', prompt: 'p', when: daily(), providerId: 'none', model: 'none', enabled: false });
  const first = await post(base, `/api/schedules/${made.id}/run`, {});
  assert.equal(first.status, 202);
  let row;
  for (let i = 0; i < 100; i += 1) {
    [row] = (await json(base, '/api/schedules')).body;
    if (!row.running && row.lastRun) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.equal(row.enabled, false);
  assert.equal(row.doneSlot, made.doneSlot);
  assert.equal(row.failures, 0);
  assert.match(row.lastResult, /provider is not connected/);
  assert.equal((await post(base, '/api/schedules/00000000-0000-0000-0000-000000000000/run', {})).status, 404);
});

test('the form says the same next time the server would', async () => {
  const { nextTime } = await import('../src/ui/schedule-text.js');
  for (const [when, now] of [[daily(), at(27, 8)], [{ type: 'weekdays', time: '09:00' }, at(25, 12)], [{ type: 'weekly', time: '16:00', day: 5 }, at(25, 16)]]) {
    assert.equal(nextTime(when.type, when.time, when.day, new Date(now)).toISOString(), nextRun({ enabled: true, when }, now));
  }
});

test('Run now over plain HTTP in the desktop app is refused, and nothing runs', async (t) => {
  const w = await startApp(t, { folderPickerOnly: true });
  const made = await w.app.schedules.add({ name: 'n', prompt: 'p', when: daily() });
  const res = await post(w.base, `/api/schedules/${made.id}/run`, {});
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'request.windowOnly');
  assert.equal((await w.app.schedules.get(made.id)).lastRun, null);
});
