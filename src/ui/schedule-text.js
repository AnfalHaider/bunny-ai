// How a schedule's interval is said: 60 → "every hour", 1440 → "every day", 10080 → "every week", other multiples of 60 → "every N hours", else "every N min". Four languages (i18n-agent.js).
import { t, fill } from './i18n.js';

/** A time of day the way this person's computer writes it ("8:00", "8:00 AM"). */
export const clockText = (date) => date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const atTime = (time) => { const [h, m] = String(time).split(':').map(Number); return clockText(new Date(2026, 0, 1, h, m)); };

/** F1: how a fixed time is said: "every day at 8:00", "weekdays at 9:00", "Fridays at 16:00". English only, like the app. */
export function whenText(when) {
  if (when.type === 'daily') return `every day at ${atTime(when.time)}`;
  if (when.type === 'weekdays') return `weekdays at ${atTime(when.time)}`;
  return `${DAYS[when.day]}s at ${atTime(when.time)}`;
}

/** "today 16:00", "tomorrow 8:00", "Fri 16:00" */
export function dayTimeText(date, now = new Date()) {
  const days = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : date.toLocaleDateString('en', { weekday: 'short' });
  return `${day} ${clockText(date)}`;
}

/** The next time a fixed schedule would run after now, for the form to say before it is added (the server decides the real one). */
export function nextTime(type, time, day, now = new Date()) {
  const [h, m] = String(time).split(':').map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  for (let i = 0; i <= 8; i += 1) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
    const on = type === 'daily' || (type === 'weekdays' ? at.getDay() >= 1 && at.getDay() <= 5 : at.getDay() === day);
    if (on && at > now) return at;
  }
  return null;
}

export function everyText(minutes, code = 'en') {
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 1) return fill(t('schedule.everyMin', code), { n: String(minutes) });
  if (m === 60) return t('schedule.everyHour', code);
  if (m === 1440) return t('schedule.everyDay', code);
  if (m === 10080) return t('schedule.everyWeek', code);
  if (m % 60 === 0) return fill(t('schedule.everyHours', code), { n: String(m / 60) });
  return fill(t('schedule.everyMin', code), { n: String(m) });
}
