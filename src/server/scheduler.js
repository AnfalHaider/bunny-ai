/**
 * Scheduled tasks: a prompt that runs on its own, on an interval or (F1) at fixed times (scheduleTimes.js).
 *
 * The schedule is kept in the profile and run by the server process. Each task
 * names a provider and model, so a task runs on the same footing as a chat the
 * person started by hand.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { cleanWhen, decide, latestSlot } from './scheduleTimes.js';

const MIN_INTERVAL_MINUTES = 1;
/** E4: a task that fails this many runs in a row is paused (a removed model, no credit, a provider gone: every run would fail the same way) and the person is told. */
export const PAUSE_AFTER_FAILURES = 3;

const badTime = () => Object.assign(new Error('Choose a time between 00:00 and 23:59.'), { code: 'schedule.badTime' });
/** An older build reads only everyMinutes: a timed task must not look hourly to it. */
const everyOf = (when) => (when.type === 'weekly' ? 10_080 : 1440);

export function createScheduleStore({ file, now: clock = () => Date.now() }) {
  let schedules = [];
  let loaded = false;

  async function load() {
    if (loaded) return schedules;
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (Array.isArray(parsed)) schedules = parsed;
    } catch {
      schedules = [];
    }
    loaded = true;
    return schedules;
  }

  async function persist() {
    await writeFile(file, JSON.stringify(schedules, null, 2), 'utf8');
  }

  async function list() {
    await load();
    return [...schedules].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  async function get(id) {
    await load();
    return schedules.find((s) => s.id === id) ?? null;
  }

  async function add({ name, prompt, everyMinutes = 60, providerId = null, model = null, enabled = true, permissionMode = 'plan', folder = null, when = null }) {
    await load();
    const cleanName = String(name ?? '').trim();
    const cleanPrompt = String(prompt ?? '').trim();
    if (!cleanName) throw Object.assign(new Error('A schedule needs a name'), { code: 'schedule.nameRequired' });
    if (!cleanPrompt) throw Object.assign(new Error('A schedule needs a prompt'), { code: 'schedule.promptRequired' });
    const timed = when == null ? null : cleanWhen(when);
    if (when != null && !timed) throw badTime();
    const every = timed ? everyOf(timed) : Math.max(MIN_INTERVAL_MINUTES, Math.round(Number(everyMinutes) || 60));
    const schedule = {
      id: randomUUID(),
      name: cleanName.slice(0, 80),
      prompt: cleanPrompt.slice(0, 4000),
      everyMinutes: every,
      providerId,
      model,
      // What a run may do: look only (plan) unless it was set up to make changes (auto),
      // and the folder it works in, if any.
      permissionMode: permissionMode === 'auto' ? 'auto' : 'plan',
      folder: folder ? String(folder) : null,
      enabled: Boolean(enabled),
      lastRun: null,
      lastResult: null,
      createdAt: new Date().toISOString(),
      // the latest past slot counts as done, so nothing runs at once
      ...(timed ? { when: timed, doneSlot: latestSlot(timed, clock()) } : {}),
    };
    schedules.push(schedule);
    await persist();
    return schedule;
  }

  async function update(id, patch) {
    await load();
    const schedule = schedules.find((s) => s.id === id);
    if (!schedule) throw Object.assign(new Error('No such schedule'), { code: 'schedule.notFound' });
    // checked before anything is changed, so a refused time writes nothing
    const timed = patch.when == null ? null : cleanWhen(patch.when);
    if (patch.when != null && !timed) throw badTime();
    const wasOn = schedule.enabled;
    if (patch.name !== undefined) schedule.name = String(patch.name).trim().slice(0, 80) || schedule.name;
    if (patch.prompt !== undefined) schedule.prompt = String(patch.prompt).trim().slice(0, 4000) || schedule.prompt;
    if (patch.everyMinutes !== undefined) {
      schedule.everyMinutes = Math.max(MIN_INTERVAL_MINUTES, Math.round(Number(patch.everyMinutes) || 60));
    }
    if (timed) { schedule.when = timed; schedule.everyMinutes = everyOf(timed); }
    else if (patch.when === null) { delete schedule.when; delete schedule.doneSlot; delete schedule.missed; }
    if (patch.providerId !== undefined) schedule.providerId = patch.providerId;
    if (patch.model !== undefined) schedule.model = patch.model;
    if (patch.enabled !== undefined) {
      schedule.enabled = Boolean(patch.enabled);
      if (schedule.enabled) { schedule.failures = 0; schedule.pausedAt = null; schedule.pausedReason = null; schedule.noticeSeen = true; } // turned back on by the person: a fresh start
    }
    // new times, or switched back on: nothing runs at once and nothing is caught up
    if (schedule.when && (timed || (schedule.enabled && !wasOn))) { schedule.doneSlot = latestSlot(schedule.when, clock()); delete schedule.missed; }
    if (patch.noticeSeen === true) schedule.noticeSeen = true; // the page has told the person (once)
    await persist();
    return schedule;
  }

  /** Switch a task off with the reason; the page tells the person once. */
  async function pause(id, reason) {
    await load();
    const schedule = schedules.find((s) => s.id === id);
    if (!schedule) return null;
    Object.assign(schedule, { enabled: false, pausedAt: new Date(clock()).toISOString(), pausedReason: String(reason).slice(0, 300), noticeSeen: false });
    await persist();
    return schedule;
  }

  async function remove(id) {
    await load();
    const before = schedules.length;
    schedules = schedules.filter((s) => s.id !== id);
    await persist();
    return schedules.length !== before;
  }

  /** The schedules that are due, and have not run since their last tick. A timed one comes back with the slot it is for. */
  async function due(now = clock()) {
    await load();
    const out = [];
    let changed = false;
    for (const s of schedules) {
      if (!s.enabled) continue;
      if (s.when === undefined) {
        if (!s.lastRun || now - new Date(s.lastRun).getTime() >= s.everyMinutes * 60_000) out.push(s);
        continue;
      }
      const next = decide(s, now);
      if (next.action === 'run') { out.push({ ...s, dueSlot: next.slot, dueLate: next.late }); continue; }
      if (next.action === 'none') continue;
      changed = true;
      if (next.action === 'bad') { s.enabled = false; s.pausedAt = new Date(now).toISOString(); s.pausedReason = 'Its time could not be read, so it will not run on a guess. Delete it and add it again.'; s.noticeSeen = false; continue; }
      s.doneSlot = next.slot;
      if (next.action === 'skip') { s.missed = next.slot; delete s.late; }
    }
    if (changed) await persist();
    return out;
  }

  /** A run begins. Written BEFORE it runs, so a crash never repeats a slot; the row then says the run did not finish. */
  async function start(id, { slot = null, late = false } = {}) {
    await load();
    const schedule = schedules.find((s) => s.id === id);
    if (!schedule) return null;
    schedule.unfinished = true;
    delete schedule.missed;
    if (slot) { schedule.doneSlot = slot; if (late) schedule.late = slot; else delete schedule.late; }
    else delete schedule.late;
    await persist();
    return schedule;
  }

  /**
   * Record a run. `ok: false` is a failed run (an error before any text, a run that stopped part-way, a model or provider that is gone): it counts toward the pause.
   * A good run clears the count. The pause is a plain `enabled: false` with the reason and `noticeSeen: false`, which the page turns into one notification.
   */
  async function markRun(id, result, { ok = true, manual = false, session = null } = {}) {
    await load();
    const schedule = schedules.find((s) => s.id === id);
    if (!schedule) return null;
    schedule.lastRun = new Date().toISOString();
    schedule.lastResult = String(result ?? '').slice(0, 1000);
    schedule.lastFailed = !ok;
    if (session) schedule.lastSession = String(session); else delete schedule.lastSession; // the chat of this run, for "Open the chat"; a run that made none has none
    delete schedule.unfinished;
    // F2: a failed Run now does not count toward the pause
    schedule.failures = ok ? 0 : (Number(schedule.failures) || 0) + (manual ? 0 : 1);
    if (!ok && schedule.failures >= PAUSE_AFTER_FAILURES && schedule.enabled) {
      schedule.enabled = false;
      schedule.pausedAt = schedule.lastRun;
      schedule.pausedReason = `${schedule.failures} runs in a row failed. The last: ${schedule.lastResult.replace(/^(failed|stopped): /, '').split('\n')[0].slice(0, 200)}`;
      schedule.noticeSeen = false;
    }
    await persist();
    return schedule;
  }

  return { list, get, add, update, pause, remove, due, start, markRun };
}
