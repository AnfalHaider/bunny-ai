// How a schedule's interval is said: 60 → "every hour", 1440 → "every day", 10080 → "every week", other multiples of 60 → "every N hours", else "every N min". Four languages (i18n-agent.js).
import { t, fill } from './i18n.js';

export function everyText(minutes, code = 'en') {
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 1) return fill(t('schedule.everyMin', code), { n: String(minutes) });
  if (m === 60) return t('schedule.everyHour', code);
  if (m === 1440) return t('schedule.everyDay', code);
  if (m === 10080) return t('schedule.everyWeek', code);
  if (m % 60 === 0) return fill(t('schedule.everyHours', code), { n: String(m / 60) });
  return fill(t('schedule.everyMin', code), { n: String(m) });
}
