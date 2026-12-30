/** Plain-text matching for replacing across files: one function finds the places, used to count them and to change them. No patterns; case matters. */
export const REPLACE_CAPS = { files: 200, changes: 2000, text: 2000, fileBytes: 5 * 1024 * 1024, allBytes: 20 * 1024 * 1024, readBytes: 500 * 1024 * 1024, readMs: 30_000 };

/** Places that do not overlap, in order: [{ start, end }]. A line break in `find` matches \n or \r\n. */
export function findAll(text, find) {
  const want = String(find).replace(/\r\n/g, '\n');
  if (!want) return [];
  const view = text.replace(/\r\n/g, '\n');
  const cuts = []; // places in `view` where a \r was taken out
  for (let i = text.indexOf('\r\n'); i !== -1; i = text.indexOf('\r\n', i + 2)) cuts.push(i - cuts.length);
  const real = (p) => { let lo = 0; let hi = cuts.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (cuts[mid] < p) lo = mid + 1; else hi = mid; } return p + lo; };
  const found = [];
  for (let at = view.indexOf(want); at !== -1; at = view.indexOf(want, at + want.length)) found.push({ start: real(at), end: real(at + want.length) });
  return found;
}

/** The text with each place replaced. A line break in `replace` is written as the matched one, else as the file's main one. */
export function replaceAt(text, places, replace) {
  const main = (text.match(/\r\n/g) ?? []).length * 2 > (text.match(/\n/g) ?? []).length ? '\r\n' : '\n';
  let out = ''; let from = 0;
  for (const { start, end } of places) {
    const eol = /\r?\n/.exec(text.slice(start, end))?.[0] ?? main;
    out += text.slice(from, start) + String(replace).split(/\r?\n/).join(eol);
    from = end;
  }
  return out + text.slice(from);
}
