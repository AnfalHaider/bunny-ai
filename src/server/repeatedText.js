/**
 * v0.1.20 (live test 00): the final summary appeared twice in the chat. After the app sent a reply back (the open-steps, the "check your work" or the
 * "save the files" nudge), the model wrote its summary again, and both copies were part of the one reply.
 * A paragraph of real length (80+ characters) that appears again later in the same reply is kept once, at its LAST place (the later one is the one written after the nudge).
 * Short lines, headings, list items and code fences are never touched.
 */
const MIN = 80;
/** v0.1.21: "Changed: / Checked: / Left:" short paragraphs written 2 or 3 times in one reply: only the last group stays (the short ones were under the length rule above). */
function dropEarlierSummaries(raw) {
  // where each "Changed:" summary starts: at the start, after a line break, or glued to the end of the sentence before it ("nothing.Changed:"); never inside a code fence
  const starts = [];
  for (const m of raw.matchAll(/(?:^|(?<=[\n.!?)]))[ \t]*Changed[ \t]*:/gi)) {
    if ((raw.slice(0, m.index).match(/```/g) ?? []).length % 2 === 0) starts.push(m.index);
  }
  if (starts.length < 2) return raw;
  // an earlier summary runs from its "Changed:" to the end of its "Left:" line (or to the next summary); the text between summaries that is not a summary stays
  const cuts = [];
  starts.slice(0, -1).forEach((from, k) => {
    const next = starts[k + 1];
    const left = /Left[ \t]*:/i.exec(raw.slice(from, next));
    let to = next;
    if (left) { const nl = raw.indexOf('\n', from + left.index); to = nl === -1 || nl > next ? next : nl; }
    cuts.push([from, to]);
  });
  let out = '';
  let at = 0;
  for (const [from, to] of cuts) { out += raw.slice(at, from); at = to; }
  out += raw.slice(at);
  const result = out.replace(/\n{3,}/g, '\n\n').replace(/^\s+/, '');
  return result.trim() ? result : raw;
}
const norm = (p) => p.replace(/\s+/g, ' ').trim().toLowerCase();
export function dropRepeatedParagraphs(text) {
  const raw = dropEarlierSummaries(String(text ?? ''));
  if (!raw.includes('\n\n')) return raw;
  const parts = raw.split(/(\n{2,})/); // paragraphs and the gaps between them
  const seen = new Map();
  let inFence = false;
  const fenced = parts.map((p) => { if (/^\s*```/.test(p)) inFence = !inFence; return inFence || /^\s*```/.test(p); });
  parts.forEach((p, i) => { if (i % 2 === 0 && !fenced[i] && norm(p).length >= MIN) seen.set(norm(p), i); }); // last place of each
  const out = [];
  parts.forEach((p, i) => {
    if (i % 2 === 1) { out.push(p); return; }
    if (!fenced[i] && norm(p).length >= MIN && seen.get(norm(p)) !== i) { out.pop(); return; } // an earlier copy: drop it and the gap before it
    out.push(p);
  });
  const result = out.join('').replace(/^\n+/, '');
  return result.trim() ? result : raw;
}
