/**
 * v0.1.21 L3: a read of a text or code file carries line numbers ("12: text"), so the model cites the right line.
 * The numbers are not part of the file. What a model copies back from a read (an edit's text, a whole file) must never save them,
 * but real numbered content ("1: buy milk", a YAML map with number keys) must be saved as typed.
 */
const PREFIX = /^(\d+):(?: |$)/;

/** Number the lines of `text` (already without a final newline), the first being `first`. */
export function numberLines(text, first = 1) {
  const lines = String(text).split('\n');
  return lines.map((l, i) => `${first + i}: ${l}`).join('\n');
}

/**
 * One whole run of numbered lines: every line starts with "N: ", counting up by one. Two lines or more (one line only with `single`).
 * @returns {{ first: number, lines: string[], endsNl: boolean } | null} `lines` without their numbers
 */
export function parseRun(text, { single = false } = {}) {
  const lines = String(text ?? '').split('\n');
  const endsNl = lines.length > 1 && lines[lines.length - 1] === '' ? (lines.pop(), true) : false; // a final newline
  if (lines.length < (single ? 1 : 2)) return null;
  let at = null; let first = null;
  for (const l of lines) {
    const m = PREFIX.exec(l);
    if (!m) return null;
    const n = Number(m[1]);
    if (at !== null && n !== at + 1) return null;
    if (first === null) first = n;
    at = n;
  }
  return { first, lines: lines.map((l) => l.replace(PREFIX, '')), endsNl };
}

/** The text without our line numbers, or null when it is not one whole run of them (see parseRun). Used for an edit's text, which is first looked up as typed. */
export function stripLineNumbers(text, opts) {
  const run = parseRun(text, opts);
  return run ? `${run.lines.join('\n')}${run.endsNl ? '\n' : ''}` : null;
}

/** What reads in this chat returned: line number -> text, per read (the last few), so a copy-back can be recognised. */
export function createReadRecord(max = 8) {
  const records = [];
  return {
    get size() { return records.length; },
    add({ path, first, lines, endsNl }) {
      const map = new Map();
      lines.forEach((l, i) => map.set(first + i, l));
      records.push({ path, first, map, endsNl });
      if (records.length > max) records.shift();
    },
    /**
     * The read the run is a copy of: a read of the SAME file (samePath(read's path)), where, counting only the lines that have 3 or more
     * characters that are not spaces, at least two thirds equal what that read showed at the same line numbers.
     * (A file changed to a YAML map keeps every line matching but is another file; "1: {" and "3: }" prove nothing.)
     */
    match(run, samePath = () => true) {
      let best = null;
      for (const rec of records) {
        if (!samePath(rec.path)) continue;
        let counted = 0; let same = 0;
        run.lines.forEach((l, i) => {
          if (l.replace(/\s/g, '').length < 3) return;
          counted += 1;
          if (rec.map.get(run.first + i) === l) same += 1;
        });
        if (counted > 0 && same * 3 >= counted * 2 && (!best || same > best.same)) best = { rec, same };
      }
      return best?.rec ?? null;
    },
  };
}
