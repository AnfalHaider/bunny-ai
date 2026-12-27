/**
 * F1: schedules at fixed times. Pure functions of "now", so the rules can be tested with a fixed clock.
 *
 * Times are this PC's clock; no time zone is stored. A slot is the local text YYYY-MM-DDTHH:MM, built from the calendar day
 * and the time the person chose, so an hour that happens twice (autumn) or a clock set back never runs a slot twice.
 */

export const TIMED_TYPES = ['daily', 'weekdays', 'weekly'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const HOUR = 3_600_000;
/** Bunny was closed at the time: the run still happens if it is back within this long. Longer for a task that only writes text. */
export const LATE_LIMIT = { acts: 2 * HOUR, text: 12 * HOUR };
const LATE_FROM = 5 * 60_000; // the check is every minute: a few minutes are not "late"
const AHEAD_LIMIT = 48 * HOUR; // a last slot further ahead than this means the clock was wrong

/** The `when` of a new or changed schedule, or null when it is not one (nothing is written then). */
export function cleanWhen(when) {
  if (!when || typeof when !== 'object' || !TIMED_TYPES.includes(when.type) || typeof when.time !== 'string' || !TIME.test(when.time)) return null;
  if (when.type !== 'weekly') return { type: when.type, time: when.time };
  return Number.isInteger(when.day) && when.day >= 0 && when.day <= 6 ? { type: 'weekly', time: when.time, day: when.day } : null;
}

const two = (n) => String(n).padStart(2, '0');
const slotOf = (date, time) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${time}`;
/** The moment a slot is. A spring hour that does not exist is moved on by Date itself, so it runs once, right after the jump. */
export function slotDate(slot) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(String(slot));
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}

const onDay = (when, date) => (when.type === 'daily' ? true : when.type === 'weekdays' ? date.getDay() >= 1 && date.getDay() <= 5 : date.getDay() === when.day);

/** The nearest slot walking `step` days from today: -1 = the latest not after now, +1 = the first after now. */
function walk(when, now, step) {
  const today = new Date(now);
  for (let i = 0; i <= 8; i += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + step * i, 12);
    if (!onDay(when, date)) continue;
    const slot = slotOf(date, when.time);
    const at = slotDate(slot).getTime();
    if (step < 0 ? at <= now : at > now) return slot;
  }
  return null;
}
export const latestSlot = (when, now) => walk(when, now, -1);
export const nextSlot = (when, now) => walk(when, now, 1);

/**
 * What a timed schedule should do now.
 * @returns {{ action: 'run' | 'skip' | 'none' | 'reset' | 'bad', slot?: string, late?: boolean }}
 * run: its time has come (late when Bunny was away); skip: it came too long ago; reset: the stored last slot cannot be right,
 * so note the latest one and run nothing; bad: the stored time cannot be read, so the schedule is paused, never guessed.
 */
export function decide(schedule, now) {
  const when = cleanWhen(schedule.when);
  if (!when) return { action: 'bad' };
  const slot = latestSlot(when, now);
  const done = slotDate(schedule.doneSlot);
  if (!done || done.getTime() - now > AHEAD_LIMIT) return { action: 'reset', slot };
  if (slot <= schedule.doneSlot) return { action: 'none' };
  const lateness = now - slotDate(slot).getTime();
  const limit = schedule.folder || schedule.permissionMode === 'auto' ? LATE_LIMIT.acts : LATE_LIMIT.text;
  if (lateness >= limit) return { action: 'skip', slot };
  return { action: 'run', slot, late: lateness >= LATE_FROM };
}

/** When a schedule runs next (ISO), or null when it is off or its time cannot be read. */
export function nextRun(schedule, now) {
  if (!schedule.enabled) return null;
  if (schedule.when === undefined) return new Date(schedule.lastRun ? Math.max(now, new Date(schedule.lastRun).getTime() + schedule.everyMinutes * 60_000) : now).toISOString();
  const when = cleanWhen(schedule.when);
  const slot = when && nextSlot(when, now);
  return slot ? slotDate(slot).toISOString() : null;
}
