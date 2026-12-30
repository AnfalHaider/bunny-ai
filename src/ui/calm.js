/** The calmer view of a long job: which steps fold, and what a "Thought for" row says. */
export const FOLD_OVER = 8;

/**
 * rows: { tool: true, status, extra } for a step row, { tool: false } for anything between (a sentence, a thought).
 * Returns the runs of row indexes to fold into one line each: finished steps of an older group. `folded` = steps folded before.
 */
export function foldPlan(rows, folded = 0) {
  if (rows.filter((r) => r.tool).length + folded <= FOLD_OVER) return [];
  let newest = rows.length - 1;
  while (newest >= 0 && !rows[newest].tool) newest -= 1;
  while (newest > 0 && rows[newest - 1].tool) newest -= 1;
  const runs = []; let run = [];
  const end = () => { if (run.length > 1) runs.push(run); run = []; };
  rows.slice(0, Math.max(0, newest)).forEach((r, i) => { if (r.tool && r.status === 'done' && !r.extra) run.push(i); else end(); });
  end();
  return runs;
}

const plain = (s) => String(s ?? '').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();

/** The model's own first sentence, one line, cut at a word near 80 characters. Empty when it says what `above` already says. */
export function firstSentence(thought, above = '') {
  const line = String(thought ?? '').trim().split(/\n/)[0] ?? '';
  const first = plain(/^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line);
  const said = plain(above).toLowerCase();
  if (!first || (said && said.startsWith(first.toLowerCase().replace(/[.!?]$/, '')))) return '';
  return first.length <= 80 ? first : `${first.slice(0, 80).replace(/\s+\S*$/, '')}…`;
}

/** What is left of a reply's thinking after the stretches already kept with its steps. */
export function restThinking(reply, steps) {
  const shown = steps.map((s) => s.thought ?? '').join('');
  const all = String(reply.thinking ?? '');
  if (!shown || !all.startsWith(shown)) return { thinking: all, thinkingMs: reply.thinkingMs };
  const ms = (Number(reply.thinkingMs) || 0) - steps.reduce((n, s) => n + (Number(s.thoughtMs) || 0), 0);
  return { thinking: all.slice(shown.length).trim(), thinkingMs: Math.max(0, ms) };
}
