/**
 * v0.1.21 L3: a read of a text or code file carries line numbers ("12: text"), so the model cites the right line.
 * The numbers are not part of the file. What a model copies back from a read (an edit's text, a whole file) must never save them.
 */
const PREFIX = /^(\d+):(?: |$)/;

/** Number the lines of `text` (already without a final newline), the first being `first`. */
export function numberLines(text, first = 1) {
  const lines = String(text).split('\n');
  return lines.map((l, i) => `${first + i}: ${l}`).join('\n');
}

/**
 * The text without our line numbers, or null when it is not one whole run of them: every line starts with "N: ", counting up by one.
 * Two lines or more (one line only with `single`, for an edit's text, which is first looked up as typed), so a real "12: note" is never taken for a number.
 */
export function stripLineNumbers(text, { single = false } = {}) {
  const s = String(text ?? '');
  const lines = s.split('\n');
  const tail = lines.length > 1 && lines[lines.length - 1] === '' ? lines.pop() : null; // a final newline
  if (lines.length < (single ? 1 : 2)) return null;
  let at = null;
  for (const l of lines) {
    const m = PREFIX.exec(l);
    if (!m) return null;
    const n = Number(m[1]);
    if (at !== null && n !== at + 1) return null;
    at = n;
  }
  const out = lines.map((l) => l.replace(PREFIX, '')).join('\n');
  return tail === null ? out : `${out}\n`;
}
