/**
 * v0.1.23 B: read_file with a list of paths. Each path is run as its own single read (runPart: the same permission rules, read gates, limits, cards and size caps as a lone read_file),
 * one after another. A refused or failed path is reported as refused and the others go on. The answers are put together under the one result cap; a file that does not fit whole is
 * NOT shown, is named as not shown, and is not recorded as read (recordPart is called only for what the model really gets).
 */
import { RESULT_LIMIT } from './chat.js';

export const MAX_READ_PATHS = 12;
const REFUSAL = /^(?:Blocked by|ERROR|Error|The person did not allow|Not allowed)/;
const HEADER = (p) => `=== ${p} ===\n`;
const textOf = (out) => (typeof out === 'string' ? out : null); // a picture comes back as an object: it is read on its own, with a picture of its own

/**
 * @param {string[]} paths  more than one
 * @param {{ name: string, arguments: string }} call
 * @param {(call: object) => Promise<any>} runPart  runs one read through every gate; may throw
 * @param {(call: object, out: any) => any} recordPart  the harness record for a result the model really gets; returns the text to show
 */
export async function readMany(paths, call, runPart, recordPart, { limit = RESULT_LIMIT, max = MAX_READ_PATHS } = {}) {
  const asked = paths.slice(0, max);
  const tooMany = paths.slice(max);
  const done = [];
  for (const p of asked) {
    const one = { ...call, arguments: JSON.stringify({ path: p }) };
    let out; let refused = false;
    try { out = await runPart(one); } catch (err) { out = String(err?.message ?? err); refused = true; }
    done.push({ p, one, out, refused });
  }
  const blocks = []; const notShown = []; const refusedList = [];
  let used = 0;
  const room = limit - 400; // the closing lines
  for (const d of done) {
    const t = textOf(d.out);
    if (d.refused || t === null || (REFUSAL.test(t) && t.length < 600)) {
      const why = d.refused ? d.out : t === null ? 'a picture: read it on its own with read_file' : t;
      if (t === null && !d.refused) { notShown.push(d.p); continue; }
      refusedList.push(d.p); blocks.push(`${HEADER(d.p)}Refused: ${String(why).slice(0, 500)}\n`); used += blocks.at(-1).length; continue;
    }
    const need = HEADER(d.p).length + t.length + 1;
    if (blocks.some((b) => !b.includes('\nRefused: ')) && used + need > room) { notShown.push(d.p); continue; } // one file shown already: the rest go only if whole
    if (!blocks.some((b) => !b.includes('\nRefused: ')) && used + need > room && done.length > 1 && t.length > room) { // the first real file alone is as big as the cap: shown alone
      const shown = recordPart(d.one, d.out); blocks.push(`${HEADER(d.p)}${shown}\n`); used += blocks.at(-1).length; continue;
    }
    const shown = recordPart(d.one, d.out); // the harness counts it as read only now
    blocks.push(`${HEADER(d.p)}${shown}\n`); used += blocks.at(-1).length;
  }
  const lines = [];
  if (notShown.length) lines.push(`[Not shown, the answer would be too long: ${notShown.join(', ')}. They were NOT read: read_file them again, one or two at a time.]`);
  if (tooMany.length) lines.push(`[Not read, at most ${max} paths in one call: ${tooMany.join(', ')}.]`);
  return `${blocks.join('\n')}${lines.length ? `\n${lines.join('\n')}` : ''}`.trimEnd();
}
