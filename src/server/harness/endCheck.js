/**
 * v0.1.23 C: the end check for a written document. Once per reply, and only when Bunny read two or more source files that are not code and wrote (or updated) a document for the person.
 * It is one nudge (merged with the other end checks by finishCheck, counted once against the limit of 3): look at the work against what was read, change what is wrong, or finish at once.
 * It never blocks the reply, never asks the person anything, and a rule found in a source can only restrict: it never adds an action (a task read in a file is not the person's request).
 */
import { isSecretPath } from './limits.js';
import { inventedValues } from './inventedValues.js';

const CODE = /\.(?:js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|rb|php|sh|ps1|css|html?|json|ya?ml|toml|lock|c|cc|cpp|h|hpp|cs|swift|kt)$/i;
export const MAX_MINUTES = 6; // after this the check is skipped: little time is left
const norm = (p) => String(p ?? '').replace(/\\/g, '/').toLowerCase();
const same = (a, b) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

/** The documents written and the non-code source files read (not the written ones, not secrets). */
export function endCheckFiles(ctx) {
  const b = ctx?.state?.b; if (!b) return { written: [], sources: [] };
  const written = [...new Set((b.written ?? []).map(norm))];
  const sources = [...new Set((b.readFiles ?? []).map(norm))].filter((r) => !CODE.test(r) && !isSecretPath(r)); // a file read and then written (a log appended to) is still a source
  return { written, sources };
}

/**
 * Should the end check run now? `opts`: askedThisReply (a card was asked), elapsedMs, helper (this is a helper agent's reply).
 * @returns {boolean}
 */
export function endCheckApplies(ctx, replyText, opts = {}) {
  const b = ctx?.state?.b;
  if (!b || b.endShown) return false; // once per reply
  if (ctx.workMode !== 'code' || ctx.permissionMode === 'plan' || ctx.state.noTools || opts.helper || opts.askedThisReply) return false;
  if (Number(opts.elapsedMs) >= MAX_MINUTES * 60_000) return false;
  if (/[?？]\s*$/.test(String(replyText ?? '').trim())) return false; // the reply ends in a question
  const { written, sources } = endCheckFiles(ctx);
  if (!written.length || written.some((w) => CODE.test(w))) return false; // a document, not code
  return sources.length >= 2; // drawn from two or more sources (a plain edit of one file does not count)
}

const SECRETY = /\b(?:secret|passw\w*|token|api[ _-]?key|private[ _-]?key|bearer)\b|\bsk-[\w-]{8,}|[A-Za-z0-9+/_-]{28,}/i;
const BENIGN = /^(?:git\s+(?:status|branch|log|diff|show|rev-parse|ls-files)|ls|dir|pwd|cd|mkdir|cat|type|echo|get-content|get-childitem)\b/i;
/**
 * Values in what THIS reply wrote that stand in neither the request nor anything really read. Looks only at the words the model put into files (never at the disk: old lines of a log are not its own),
 * not when a command or the web was used (a value may be worked out or looked up), and not when the chat read other files in an earlier message (those reads are not in this reply's record).
 */
export function unsupportedValues(ctx, today = new Date()) {
  const b = ctx?.state?.b; if (!b || b.usedWeb) return [];
  if (b.ran > 0 && (!Array.isArray(b.rawCmds) || b.rawCmds.some((c) => !BENIGN.test(String(c).trim())))) return []; // a command may have worked a value out; only plain looking-around commands leave the check on
  const known = new Set([...(b.readFiles ?? []), ...(b.written ?? [])].map(norm));
  for (const k of ctx.readLog?.keys?.() ?? []) { const n = norm(k); if (![...known].some((x) => same(x, n))) return []; } // an earlier message read something this reply cannot see
  const doc = (b.addedText ?? []).join('\n'); if (!doc.trim()) return [];
  const haystack = `${(ctx.typed ?? []).join('\n')}\n${(b.readText ?? []).join('\n')}`;
  return inventedValues({ doc, haystack, today }).filter((v) => !SECRETY.test(v));
}
const ASSUMED = /\b(?:unassigned|not specified|unknown|on hold|tbd|to be decided)\b/i;
/** The one short text. `unread`: files the "Not opened yet" note named that are still not read. */
export function endCheckText(unread = [], invented = []) {
  const lines = ['Before you finish, check once:'];
  if (invented.length) lines.push(`- These values in what you wrote stand in neither the request nor anything you read: ${invented.slice(0, 5).join('; ')}. Fine if you worked them out and can show from what you read where they come from; otherwise look them up or mark them as unknown.`);
  if (unread.length) lines.push(`- Not opened yet: ${unread.slice(0, 8).join(', ')}. Read ${unread.length === 1 ? 'it' : 'them'} only if it matters.`);
  lines.push('Fix by editing the file (never add a second line for the same thing, never undo a change from an earlier message). If all is right, change nothing and reply with one word: Checked. If you changed something, say in one or two sentences what changed; do not write the summary again.');
  return lines.join('\n');
}
export { ASSUMED };

const ACK_MAX = 40;
const ACK = /^(?:checked|all (?:is |looks )?(?:correct|right|good|fine)|nothing to change|no changes?(?: needed| were needed)?|looks (?:right|good|fine))\W*$/i;
/** Words after the check that are NOTHING but an acknowledgement: short, no question, no digit, not a warning. Anything else (a correction, a doubt, a question, "I could not read x") is shown. */
const NOISE_END = /(?:\s*(?:\(\s*no further output\s*\)\.?|no further output\.?|(?<=[.!?)]\s*)nothing(?:\s+(?:more|further|else))?\.))+\s*$/i; // a trailing "Nothing." counts only after a finished sentence (never "Left: Nothing.")
export function isAck(text) {
  const t = String(text ?? '').trim();
  return t.length > 0 && t.length <= ACK_MAX && !/[?？\d]/.test(t) && ACK.test(t);
}
/**
 * The reply that is kept after the end check. The person already saw the FIRST answer: it stays THE answer, always, with or without steps after the check.
 * What was written after the check is added BELOW it only when it says something new (a change, a caveat, a refusal, a question); it is dropped when it adds nothing
 * (an acknowledgement, the same words again, a restated summary whose "Changed" is not new and whose "Left" says nothing more). The words after the check are held, so what is shown is what is kept.
 * @returns {{ reply: string, append: string, showTail: boolean }} append: the words to show and keep after the first answer ('' when none)
 */
const NONE_LEFT = /^(?:nothing|none|no|nothing (?:left|else|more|further|outstanding|remaining)|no (?:outstanding|open|remaining) items?|all done)\W*$/i;
const sq = (x) => String(x).replace(/\s+/g, ' ').trim().toLowerCase();
export function settleReply({ first, tail, steppedAfter }) {
  const f = String(first ?? '').trim(); let t = String(tail ?? '').trim();
  t = t.replace(NOISE_END, '').trim(); // "Nothing." / "(No further output)" at the end of a tail is noise, not words
  const keep = (append) => (append ? { reply: `${f}\n\n${append}`, append, showTail: true } : { reply: f, append: '', showTail: false });
  if (!t) return keep('');
  if (isAck(t)) return keep('');
  if (sq(f) === sq(t) || sq(f).includes(sq(t))) return keep('');
  // the whole summary written again (Changed / Checked / Left): only what is new is added; a "Changed" counts only when steps followed the check
  if (/\b(?:Changed|Left):/i.test(t) && /\bChanged:/i.test(f)) {
    const segs = t.split(/\s*(?=\b(?:Changed|Checked|Left):)/).map((x) => x.trim()).filter(Boolean);
    // words before the first label ("I could not read budget.md. Changed: ...") and a "Checked:" part are kept unless they say nothing new (already in the first answer, an acknowledgement, or "nothing")
    const adds = (body) => { const b = String(body).trim(); return b && !sq(f).includes(sq(b)) && !NONE_LEFT.test(b) && !isAck(b); };
    const fresh = segs.filter((sg) => {
      const m = /^(Changed|Checked|Left):\s*([\s\S]*)$/i.exec(sg); if (!m) return adds(sg); // no label: the lead-in words
      const kind = m[1].toLowerCase(), body = m[2].trim();
      if (!adds(body)) return false;
      return kind === 'changed' ? steppedAfter : true; // a "Changed" is new only when steps followed; "Checked" and "Left" are kept when they add something
    });
    return keep(fresh.join('\n\n'));
  }
  return keep(t);
}
