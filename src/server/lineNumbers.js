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
    /** The read the run is a copy of: at least half of its lines equal what that read showed at the same line numbers. */
    match(run) {
      let best = null;
      for (const rec of records) {
        const same = run.lines.filter((l, i) => rec.map.get(run.first + i) === l).length;
        if (same * 2 >= run.lines.length && same > 0 && (!best || same > best.same)) best = { rec, same };
      }
      return best?.rec ?? null;
    },
  };
}
