/**
 * v0.1.23 B: read_file with a list of paths. Each path is run as its own single read (runPart: the same permission rules, read gates, limits, cards and size caps as a lone read_file),
 * one after another. A refused or failed path is reported as refused and the others go on. The answers are put together under the one result cap:
 *  - the lines about what was not shown come FIRST, so no later cut can lose them;
 *  - a file that does not fit whole is NOT shown, is named, does not count as read (the "seen" mark the read made is taken back), and when its size is known it is not even opened;
 *  - the first file may be as big as the cap: it is cut the way a lone read is (the lines left out are named);
 *  - room is kept for the notes the harness adds to each shown file.
 */
import { RESULT_LIMIT, fitNumbered } from './chat.js';

export const MAX_READ_PATHS = 12;
const REFUSAL = /^(?:ERROR:|Blocked by your permission rule|The person did not (?:allow|answer))/;
const HEADER = (p) => `=== ${p} ===\n`;
const NOTE_ROOM = 1500; // the harness's notes after a shown file ("Not opened yet", rules, …)
const HEAD_ROOM = 900; // the "Not shown" / "Not read" lines
const textOf = (out) => (typeof out === 'string' ? out : null); // a picture comes back as an object
const canon = (p) => String(p).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+/g, '/').toLowerCase();

/** The text cut to AT MOST `target` characters in all (line numbers and the note naming what was left out included). */
function fitTo(t, target) {
  if (t.length <= target) return t;
  if (/^\d+: /.test(t)) { let room = target; for (let k = 0; k < 8; k += 1) { const f = fitNumbered(t, room); if (f.length <= target) return f; room = Math.floor(room * 0.75); } }
  return `${t.slice(0, Math.max(0, target - 120))}\n[Cut to ${target} characters. Read the rest with start_line and end_line.]`;
}

/**
 * @param {string[]} paths  more than one
 * @param {{ name: string, arguments: string }} call
 * @param {(call: object) => Promise<any>} runPart  runs one read through every gate; may throw
 * @param {(call: object, out: any) => any} recordPart  the harness record for a result the model really gets; returns the text to show
 * @param {{ limit?: number, max?: number, seen?: { before: (p: string) => Promise<any>, restore: (b: any) => void }, sizeOf?: (p: string) => Promise<number|null> }} [opt]
 */
export async function readMany(paths, call, runPart, recordPart, { limit = RESULT_LIMIT, max = MAX_READ_PATHS, seen = null, sizeOf = null } = {}) {
  const uniq = []; const keys = new Set();
  for (const p of paths) { const k = canon(p); if (!keys.has(k)) { keys.add(k); uniq.push(String(p)); } }
  const asked = uniq.slice(0, max); const tooMany = uniq.slice(max);
  const blocks = []; const notShown = []; // notShown: { p, why }
  let used = 0; let shownCount = 0;
  const left = () => limit - HEAD_ROOM - used;
  for (const p of asked) {
    const one = { ...call, arguments: JSON.stringify({ path: p }) };
    if (shownCount > 0 && sizeOf) { // a file known to be too big for what is left is not even opened: no card, no "read" mark
      let est = null; try { est = await sizeOf(p); } catch { est = null; }
      if (est !== null && est * 1.2 + HEADER(p).length + NOTE_ROOM > left()) { notShown.push({ p, why: 'the answer would be too long' }); continue; }
    }
    const snap = seen ? await seen.before(p).catch(() => null) : null;
    let out; let refused = false;
    try { out = await runPart(one); } catch (err) { out = `ERROR: ${String(err?.message ?? err)}`; refused = true; }
    const t = textOf(out);
    if (t === null) { seen?.restore(snap); notShown.push({ p, why: 'a picture: read it on its own' }); continue; }
    if (refused || REFUSAL.test(t)) { // named as refused; the harness still records it (it was tried)
      try { recordPart(one, t); } catch { /* a record never stops the read */ }
      const b = `${HEADER(p)}Refused: ${t.slice(0, 500)}\n`; blocks.push(b); used += b.length; continue;
    }
    const need = HEADER(p).length + t.length + 1 + NOTE_ROOM;
    if (need <= left()) { const shown = recordPart(one, out); const b = `${HEADER(p)}${shown}\n`; blocks.push(b); used += b.length; shownCount += 1; continue; }
    if (shownCount === 0) { // the first file may be as big as the cap: cut the way a lone read is, the lines left out named
      const target = Math.max(2000, left() - HEADER(p).length - 1 - NOTE_ROOM);
      const fitted = fitTo(t, target);
      const shown = recordPart(one, fitted); const b = `${HEADER(p)}${shown}\n`; blocks.push(b); used += b.length; shownCount += 1; continue;
    }
    seen?.restore(snap); notShown.push({ p, why: 'the answer would be too long' }); // not shown: not read
  }
  const head = [];
  const why = [...new Set(notShown.map((n) => n.why))];
  for (const w of why) head.push(`[Not shown (${w}): ${notShown.filter((n) => n.why === w).map((n) => n.p).join(', ')}. They were NOT read: read_file them again${w.startsWith('a picture') ? '' : ', one or two at a time'}.]`);
  if (tooMany.length) head.push(`[Not read, at most ${max} paths in one call: ${tooMany.join(', ')}.]`);
  return `${head.length ? `${head.join('\n')}\n` : ''}${blocks.join('\n')}`.trimEnd();
}
