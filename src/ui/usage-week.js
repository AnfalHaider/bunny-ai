// F9: Settings, Usage and data: the last seven days as bars. Days before Bunny started counting say "not counted", never zero.
// Its own bars rather than chart.js, which cannot show a day that was not counted.
import { PLACES_STRINGS } from './i18n-places.js';

const say = (key, vars = {}) => Object.entries(vars).reduce((text, [name, value]) => text.replace(`{${name}}`, () => value), PLACES_STRINGS.en[`places.usage.${key}`]);
const two = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; // this PC's date, as the server counts
const short = (d) => d.toLocaleDateString('en', { weekday: 'short' });

/** The seven days ending today. `counted` is false before `since` (YYYY-MM-DD). */
export function weekDays(days, since, today = new Date()) {
  return [6, 5, 4, 3, 2, 1, 0].map((back) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    const key = dayKey(date);
    const counted = Boolean(since) && key >= since;
    return { key, label: short(date), counted, tokens: counted ? Number(days?.[key]?.tokens) || 0 : null, messages: counted ? Number(days?.[key]?.messages) || 0 : null };
  });
}

/** 940 -> "940", 2100000 -> "2.1M" */
export const compact = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** @returns the chart's box, or null when the server sends no days (nothing to draw, so nothing is shown). */
export function weekChart({ days, since }, doc = document, today = new Date()) {
  if (!since) return null;
  const week = weekDays(days, since, today);
  const el = (tag, className, textContent) => Object.assign(doc.createElement(tag), { className, ...(textContent === undefined ? {} : { textContent }) });
  const box = el('div', 'row week');
  const head = el('div', 'week-head');
  head.append(el('h3', 'name', say('last7')));
  const pick = el('div', 'week-pick');
  pick.setAttribute('role', 'group');
  pick.setAttribute('aria-label', say('show'));
  const bars = el('div', 'week-bars');
  bars.setAttribute('role', 'img');
  const paint = (unit) => {
    const most = Math.max(1, ...week.map((d) => d[unit] ?? 0));
    bars.setAttribute('aria-label', `${say('last7')}: ${week.map((d) => `${d.label} ${d.counted ? `${compact(d[unit])} ${say(unit).toLowerCase()}` : say('notCounted')}`).join(', ')}`);
    bars.replaceChildren(...week.map((d) => {
      const col = el('div', 'week-day');
      const bar = el('i', d.counted ? (d[unit] ? '' : 'zero') : 'uncounted');
      if (d.counted && d[unit]) bar.style.height = `${Math.max(4, Math.round((d[unit] / most) * 100))}px`;
      col.append(el('span', '', d.counted ? compact(d[unit]) : ''), bar, el('span', '', d.label));
      return col;
    }));
    for (const b of pick.children) b.setAttribute('aria-pressed', String(b.dataset.unit === unit));
  };
  for (const unit of ['tokens', 'messages']) {
    const b = el('button', 'btn small', say(unit));
    b.type = 'button';
    b.dataset.unit = unit;
    b.addEventListener('click', () => paint(unit));
    pick.append(b);
  }
  head.append(pick);
  const sum = (unit) => week.reduce((n, d) => n + (d[unit] ?? 0), 0);
  const totals = el('p', 'desc', `${say('aboutTokens', { tokens: compact(sum('tokens')) })} · ${say('nMessages', { count: sum('messages').toLocaleString('en') })} · ${say('noCost')}`);
  const table = el('details', 'how-rules');
  table.append(el('summary', '', say('table')));
  const list = el('ul', 'week-list');
  for (const d of week) {
    const words = !d.counted ? say('notCounted') : d.messages ? say('counted', { tokens: compact(d.tokens), messages: d.messages.toLocaleString('en') }) : say('none');
    list.append(el('li', '', `${d.label}: ${words}`));
  }
  table.append(list);
  box.append(head, totals, bars, el('p', 'desc', week.some((d) => !d.counted) ? `${say('estimate')} ${say('before', { date: since })}` : say('estimate')), table);
  paint('tokens');
  return box;
}
