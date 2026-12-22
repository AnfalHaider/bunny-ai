/**
 * Piece C owns this file and ../writeLimit.js. Typed limits, enforced (Security's F1 and F2 at cde7a4af are answered in writeLimit.js; see its header).
 *   limitFor      the rule for this reply: the one kept on the session record, plus the person's new typed messages (only origin 'person', see app.js) folded in. A typed lift ends it.
 *   limitGate     before a tool runs: set_limits (tightens only), then every file write and every command that writes files, on the REAL path (ctx.canon) of what would be written.
 *   limitToolDefinitions  the set_limits tool.
 * The rule is kept on the session record (typedLimits), so it survives compaction and a new run.
 */
import { createHash } from 'node:crypto';
import { foldRule, applySetLimits, writeRefusal, commandRefusal, ruleChip } from '../writeLimit.js';

const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'multi_edit', 'append_file', 'download_file', 'make_word', 'make_excel', 'make_powerpoint']);
const COMMAND_TOOLS = new Set(['run_command', 'start_process']);

/** @returns {null | object} */
export function limitFor(ctx) {
  const saved = ctx.saved && typeof ctx.saved === 'object' ? ctx.saved : null;
  const typed = Array.isArray(ctx.typed) ? ctx.typed : [];
  // Messages are tracked by id and content (Security F3), not by a count: a rewind that drops messages, or an edit that adds a limit, is read again.
  const ids = Array.isArray(ctx.typedIds) ? ctx.typedIds : [];
  const keys = typed.map((text, i) => `${ids[i] ?? `#${i}`}:${createHash('sha1').update(String(text)).digest('hex').slice(0, 10)}`);
  const seen = Array.isArray(saved?.seen) ? saved.seen : [];
  const still = seen.every((k) => keys.includes(k)); // every message read before is still there, unchanged
  // otherwise something was removed or changed: read them all again; the kept rule stays only while the words it came from are still there (a limit never falls away by itself)
  const base = still ? (saved?.rule ?? null) : (saved?.rule?.quote && typed.some((t) => String(t).includes(saved.rule.quote)) ? saved.rule : null);
  // the record keeps only the newest keys (sessions.js caps it): everything before the oldest kept one was read already, so an old lift is never read again on top of a newer limit (Security N6)
  const startAt = still && seen.length ? Math.max(0, keys.indexOf(seen[0])) : 0;
  const seenSet = new Set(seen);
  const fresh = still ? typed.filter((_, i) => i >= startAt && !seenSet.has(keys[i])) : typed;
  const rule = foldRule(base, fresh);
  const keep = keys.filter((k) => !k.startsWith('current:')); // the window's own message that is not on the record yet is read again next time
  if (ctx.state) ctx.state.limitsSeen = keep;
  if (rule || saved) ctx.save?.(rule, keep);
  return rule;
}

/** @returns {Promise<null | { error: string } | { done: string }>} */
export async function limitGate(ctx, name, args) {
  if (name === 'set_limits') {
    const out = applySetLimits(ctx.state?.limits ?? null, args, ctx.typed);
    if (out.error) return { error: out.error };
    ctx.state.limits = out.rule;
    ctx.save?.(out.rule, ctx.state?.limitsSeen ?? []);
    return { done: `Limit set (it can only be lifted by the person): ${ruleChip(out.rule)}` };
  }
  const rule = ctx.state?.limits ?? null;
  if (!rule) return null;
  const canon = (p) => (typeof ctx.canon === 'function' ? ctx.canon(p) : false);
  if (WRITE_TOOLS.has(name)) {
    const path = String(args?.path ?? '');
    const why = writeRefusal(rule, await canon(path), path);
    return why ? { error: why } : null;
  }
  if (COMMAND_TOOLS.has(name)) {
    const cwd = String(args?.cwd ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
    const why = await commandRefusal(rule, String(args?.command ?? ''), (t) => canon(/^([a-z]:|[\\/])/i.test(t) || !cwd ? t : `${cwd}/${t}`));
    return why ? { error: why } : null;
  }
  return null;
}

/** @returns {object[]} */
export function limitToolDefinitions(ctx) {
  if (!ctx.root) return [];
  return [{
    type: 'function',
    function: {
      name: 'set_limits',
      description: 'Call this the moment the person states a limit on what you may do ("do not change the source", "only write in out", "no commands", "do not touch package.json"), in any wording. '
        + 'It can only make the limits stricter, never looser, and only the person can lift one. "quote" must be the person\'s own words, copied exactly from their message.',
      parameters: {
        type: 'object',
        properties: {
          quote: { type: 'string', description: "The person's words that state the limit, copied exactly." },
          read_only: { type: 'array', items: { type: 'string' }, description: 'Paths (files or folders in the work folder) that must not be written.' },
          write_only: { type: 'array', items: { type: 'string' }, description: 'The only paths that may be written.' },
          no_code: { type: 'boolean', description: 'No code files may be written.' },
          no_commands: { type: 'boolean', description: 'No commands may be run.' },
        },
        required: ['quote'],
      },
    },
  }];
}
