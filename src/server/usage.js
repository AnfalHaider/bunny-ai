/**
 * Usage: what each provider has been used for.
 *
 * The numbers are estimates, not invoices: the app counts characters the same
 * way the context meter does, because that is the only number it can honestly
 * produce without asking the provider what it charged.
 *
 * F9: beside the totals, messages and tokens per day of this PC's calendar, kept 90 days in their own file, with the day counting began.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { estimateTokens } from './sessions.js';

const KEEP_DAYS = 90;
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function createUsageStore({ file, now = () => new Date() }) {
  const daysFile = file.replace(/(\.json)?$/, '-days.json');
  let usage = {};
  let week = { since: null, days: {} };
  let loading = null;

  const readJson = async (path) => { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; } };
  const persistDays = () => writeFile(daysFile, JSON.stringify(week), 'utf8');

  async function read() {
    const parsed = await readJson(file);
    if (parsed && typeof parsed === 'object') usage = parsed;
    const saved = await readJson(daysFile); // a missing or damaged file starts empty, counting from today
    if (typeof saved?.since === 'string' && saved.days && typeof saved.days === 'object') {
      const good = ([, v]) => Number.isFinite(v?.messages) && Number.isFinite(v?.tokens); // a hand-edited entry is dropped
      week = { since: saved.since, days: Object.fromEntries(Object.entries(saved.days).filter(good)) };
    }
    else {
      week = { since: dayKey(now()), days: {} };
      await persistDays().catch(() => {}); // written again with the next count
    }
    return usage;
  }

  // one read, shared: two callers at start must not read over each other's counts
  const load = () => (loading ??= read());

  async function persist() {
    await writeFile(file, JSON.stringify(usage, null, 2), 'utf8');
  }

  /** Count one exchange against a provider. */
  async function record({ providerId, model = null, messages = [] }) {
    if (!providerId) return;
    await load();
    const row = usage[providerId] ?? { messages: 0, tokens: 0, sessions: 0, models: {}, lastUsed: null };
    const at = now();
    const today = week.days[dayKey(at)] ?? { messages: 0, tokens: 0 };
    for (const message of messages) {
      const content = Array.isArray(message.content)
        ? message.content.map((part) => part.text ?? '').join(' ')
        : String(message.content ?? '');
      row.tokens += estimateTokens(content) + 4;
      row.messages += 1;
      today.tokens += estimateTokens(content) + 4;
      today.messages += 1;
    }
    week.days[dayKey(at)] = today;
    const oldest = dayKey(new Date(at.getFullYear(), at.getMonth(), at.getDate() - (KEEP_DAYS - 1)));
    for (const key of Object.keys(week.days)) if (key < oldest) delete week.days[key];
    if (model) {
      row.models[model] = (row.models[model] ?? 0) + 1;
    }
    row.lastUsed = new Date().toISOString();
    usage[providerId] = row;
    await persist();
    await persistDays();
  }

  /** The days and the day counting began, for the chart. */
  async function days() {
    await load();
    return { days: week.days, since: week.since };
  }

  /** Count a chat against a provider when it is created or answered. */
  async function recordSession(providerId) {
    if (!providerId) return;
    await load();
    const row = usage[providerId] ?? { messages: 0, tokens: 0, sessions: 0, models: {}, lastUsed: null };
    row.sessions += 1;
    usage[providerId] = row;
    await persist();
  }

  async function list() {
    await load();
    return Object.entries(usage)
      .map(([providerId, row]) => ({ providerId, ...row }))
      .sort((a, b) => b.tokens - a.tokens);
  }

  async function total() {
    const rows = await list();
    return rows.reduce((sum, row) => sum + row.tokens, 0);
  }

  async function reset() {
    await load();
    usage = {};
    week = { since: dayKey(now()), days: {} };
    await persist();
    await persistDays();
  }

  load(); // counting begins when this version first runs, not at the first message
  return { list, total, days, record, recordSession, reset };
}
