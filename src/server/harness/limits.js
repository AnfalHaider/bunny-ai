/**
 * Piece C owns this file and ../writeLimit.js. Typed limits, enforced (Security's F1 and F2 at cde7a4af are answered in writeLimit.js; see its header).
 *   limitFor      the rule for this reply: the one kept on the session record, plus the person's new typed messages (only origin 'person', see app.js) folded in. A typed lift ends it.
 *   limitGate     before a tool runs: set_limits (tightens only), then every file write and every command that writes files, on the REAL path (ctx.canon) of what would be written.
 *   limitToolDefinitions  the set_limits tool.
 * The rule is kept on the session record (typedLimits), so it survives compaction and a new run.
 */
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { foldRule, applySetLimits, writeRefusal, commandRefusal, ruleChip, stripResolved } from '../writeLimit.js';
import { namedOutputs, safeRelative } from '../namedOutputs.js';

const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'multi_edit', 'download_file', 'make_word', 'make_excel', 'make_powerpoint']);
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
  return resolveFor(rule, ctx.root);
}

// ---- v0.1.21 piece L6 --------------------------------------------------------------------------------------------------------------------------------------------------

const SKIP = new Set(['node_modules', '.git', '.bunny']);
/** Files in the folder (relative, up to three levels deep), for "the log" -> log.md. */
function filesIn(root) {
  const out = [];
  const walk = (dir, rel, depth) => {
    let entries = []; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= 2000) return;
      if (e.isDirectory()) { if (depth < 3 && !SKIP.has(e.name)) walk(join(dir, e.name), rel ? `${rel}/${e.name}` : e.name, depth + 1); } else if (e.isFile()) out.push(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  if (root) walk(root, '', 0);
  return out;
}
/** The rule with "the log" worked out: a noun is a file only when exactly one file in the folder fits; otherwise it is listed as unclear (the model is told to ask). Never saved. */
export function resolveFor(rule, root) {
  if (!rule?.allowMode || !rule.allowNouns?.length) return rule;
  const names = filesIn(root); const files = []; const unclear = [];
  for (const noun of rule.allowNouns) {
    const forms = new Set([noun, noun.replace(/s$/, ''), `${noun}s`]);
    const fit = names.filter((f) => (f.split('/').pop().toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)).some((tok) => forms.has(tok)));
    if (fit.length === 1) files.push(fit[0]); else unclear.push({ noun, count: fit.length });
  }
  return { ...rule, resolved: { files, unclear } };
}

const AFFIRM = /^\W*(?:yes|yep|yeah|y|ok|okay|sure|allow|go\s+ahead|do\s+it|fine|please\s+do|approve)\b/i;
const REFUSE = /\b(?:no|not|don'?t|dont|never|skip|keep|protected|cancel|stop|leave|unchanged|untouched)\b/i;
const FILE_NAMED = /[\w@\-]+(?:[\\/][\w@.\-]+)*\.[a-z0-9]{1,5}\b|[\w@.\-]+(?:[\\/][\w@.\-]+)+\.[a-z0-9]{1,5}\b/gi;
// Only a plain request to change ONE named file lifts anything: "May I edit board.md?". The model writes the question and the choices, so a question that
// asks something else, names more than one file, holds a negation or a side note ("keep config.json as it is?", "(this also touches ...)") lifts nothing.
const ASK_SHAPE = /^\W*(?:(?:may|can|could|shall|should)\s+i|is\s+it\s+(?:ok|okay|alright|fine)\s+(?:if\s+i|for\s+me\s+to)|do\s+you\s+(?:allow|want)\s+me\s+to)\s+(?:please\s+)?(?:change|edit|update|create|modify|write\s+to|write|delete|overwrite|rewrite)\s+/i;
const SIDE_NOTE = /[()\[\]{}]|\b(?:not|n't|never|keep|leave|unchanged|untouched|without|as\s+is|as\s+it\s+is|protected|except|instead|rather|also|and|or|everything|all|any)\b/i;
const namedFiles = (text) => [...new Set([...String(text).matchAll(FILE_NAMED)].map((m) => safeRelative(m[0])).filter(Boolean))];
/**
 * A question card the PERSON answered in the window (askGate.answered calls this; app.js tags the answer `from: 'window'`, and 'device' for a paired phone): a plain yes to "May I edit <one file>?" lifts the limit for that file.
 * Nothing else lifts: not a scheduled run, a device, or an answer from a device; not a question that names no file, or two, or has a negation or a side note; not a choice or typed words that name another file;
 * and the model's own text, a file or a page never reach here.
 */
export function liftFromAnswer(ctx, q, a) {
  const rule = ctx.state?.limits;
  if (!rule || !a || a.skipped) return;
  if (ctx.scheduled || ctx.remote || ctx.device || a.from !== 'window') return;
  const question = String(q?.question ?? '').trim();
  if (question.length > 200 || (question.match(/\?/g) ?? []).length > 1 || !ASK_SHAPE.test(question) || SIDE_NOTE.test(question.replace(ASK_SHAPE, ''))) return;
  const asked = namedFiles(question);
  if (asked.length !== 1) return;
  const labels = (Array.isArray(q?.choices) ? q.choices : []).map((c) => String(c?.label ?? c ?? ''));
  const picked = (Array.isArray(a.choices) ? a.choices : []).map(String).filter((c) => labels.length === 0 || labels.includes(c));
  const typed = String(a.text ?? '').trim().slice(0, 300);
  const said = [picked.join(', '), typed].filter(Boolean).join(' | ');
  if (!said || !AFFIRM.test(said) || REFUSE.test(said)) return;
  if (namedFiles(said).some((f) => f.toLowerCase() !== asked[0].toLowerCase())) return; // the answer names another file: not the one asked about
  const next = { ...rule, lifted: [...new Set([...(rule.lifted ?? []), asked[0]])].slice(0, 24) };
  ctx.state.limits = next;
  ctx.save?.(stripResolved({ ...next }), ctx.state.limitsSeen ?? []);
}

/** @returns {Promise<null | { error: string } | { done: string }>} */
export async function limitGate(ctx, name, args) {
  if (name === 'set_limits') {
    const out = applySetLimits(ctx.state?.limits ?? null, args, ctx.typed);
    if (out.error) return { error: out.error };
    ctx.state.limits = resolveFor(out.rule, ctx.root);
    ctx.save?.(stripResolved({ ...out.rule }), ctx.state?.limitsSeen ?? []);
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
