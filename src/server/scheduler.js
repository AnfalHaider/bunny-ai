/**
 * Scheduled tasks: a prompt that runs on its own, on an interval.
 *
 * The schedule is kept in the profile and run by the server process. Each task
 * names a provider and model, so a task runs on the same footing as a chat the
 * person started by hand.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const MIN_INTERVAL_MINUTES = 1;
/** E4: a task that fails this many runs in a row is paused (a removed model, no credit, a provider gone: every run would fail the same way) and the person is told. */
export const PAUSE_AFTER_FAILURES = 3;

export function createScheduleStore({ file }) {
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

  async function add({ name, prompt, everyMinutes = 60, providerId = null, model = null, enabled = true, permissionMode = 'plan', folder = null }) {
    await load();
    const cleanName = String(name ?? '').trim();
    const cleanPrompt = String(prompt ?? '').trim();
    if (!cleanName) throw Object.assign(new Error('A schedule needs a name'), { code: 'schedule.nameRequired' });
    if (!cleanPrompt) throw Object.assign(new Error('A schedule needs a prompt'), { code: 'schedule.promptRequired' });
    const every = Math.max(MIN_INTERVAL_MINUTES, Math.round(Number(everyMinutes) || 60));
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
    };
    schedules.push(schedule);
    await persist();
    return schedule;
  }

  async function update(id, patch) {
    await load();
    const schedule = schedules.find((s) => s.id === id);
    if (!schedule) throw Object.assign(new Error('No such schedule'), { code: 'schedule.notFound' });
    if (patch.name !== undefined) schedule.name = String(patch.name).trim().slice(0, 80) || schedule.name;
    if (patch.prompt !== undefined) schedule.prompt = String(patch.prompt).trim().slice(0, 4000) || schedule.prompt;
    if (patch.everyMinutes !== undefined) {
      schedule.everyMinutes = Math.max(MIN_INTERVAL_MINUTES, Math.round(Number(patch.everyMinutes) || 60));
    }
    if (patch.providerId !== undefined) schedule.providerId = patch.providerId;
    if (patch.model !== undefined) schedule.model = patch.model;
    if (patch.enabled !== undefined) {
      schedule.enabled = Boolean(patch.enabled);
      if (schedule.enabled) { schedule.failures = 0; schedule.pausedAt = null; schedule.pausedReason = null; schedule.noticeSeen = true; } // turned back on by the person: a fresh start
    }
    if (patch.noticeSeen === true) schedule.noticeSeen = true; // the page has told the person (once)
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

  /** The schedules that are due, and have not run since their last tick. */
  async function due(now = Date.now()) {
    await load();
    return schedules.filter((s) => {
      if (!s.enabled) return false;
      if (!s.lastRun) return true;
      return now - new Date(s.lastRun).getTime() >= s.everyMinutes * 60_000;
    });
  }

  /**
   * Record a run. `ok: false` is a failed run (an error before any text, a run that stopped part-way, a model or provider that is gone): it counts toward the pause.
   * A good run clears the count. The pause is a plain `enabled: false` with the reason and `noticeSeen: false`, which the page turns into one notification.
   */
  async function markRun(id, result, { ok = true } = {}) {
    await load();
    const schedule = schedules.find((s) => s.id === id);
    if (!schedule) return null;
    schedule.lastRun = new Date().toISOString();
    schedule.lastResult = String(result ?? '').slice(0, 1000);
    schedule.lastFailed = !ok;
    schedule.failures = ok ? 0 : (Number(schedule.failures) || 0) + 1;
    if (!ok && schedule.failures >= PAUSE_AFTER_FAILURES && schedule.enabled) {
      schedule.enabled = false;
      schedule.pausedAt = schedule.lastRun;
      schedule.pausedReason = `${schedule.failures} runs in a row failed. The last: ${schedule.lastResult.replace(/^(failed|stopped): /, '').split('\n')[0].slice(0, 200)}`;
      schedule.noticeSeen = false;
    }
    await persist();
    return schedule;
  }

  return { list, get, add, update, remove, due, markRun };
}
