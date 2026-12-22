/**
 * v0.1.20 (live test 00): the final summary appeared twice in the chat. After the app sent a reply back (the open-steps, the "check your work" or the
 * "save the files" nudge), the model wrote its summary again, and both copies were part of the one reply.
 * A paragraph of real length (80+ characters) that appears again later in the same reply is kept once, at its LAST place (the later one is the one written after the nudge).
 * Short lines, headings, list items and code fences are never touched.
 */
const MIN = 80;
/** v0.1.21: "Changed: / Checked: / Left:" short paragraphs written 2 or 3 times in one reply: only the last group stays (the short ones were under the length rule above). */
function dropEarlierSummaries(raw) {
  // lines with their offsets; a summary glued to the end of a sentence ("nothing.Changed:") starts a line of its own
  const lines = [];
  for (let at = 0; at <= raw.length;) {
    const nl = raw.indexOf('\n', at);
    const end = nl === -1 ? raw.length : nl;
    let from = at;
    for (const m of raw.slice(at, end).matchAll(/(?<=[.!?)])(?=Changed[ \t]*:)/g)) { if (at + m.index > from) { lines.push({ from, to: at + m.index }); from = at + m.index; } }
    lines.push({ from, to: end });
    at = end + 1;
  }
  let fenced = false;
  for (const l of lines) { l.text = raw.slice(l.from, l.to); if (/^\s*(?:```|~~~)/.test(l.text)) { fenced = !fenced; l.fence = true; } else l.fence = fenced; }
  const LABEL = /^\s*(?:changed|checked|not checked|left)[ \t]*:/i;
  const UNDER = /^(?:\s*(?:[-*•]|\d+[.)])\s|\s{2,}\S|\t\S)/; // a list item or an indented line under a label
  // A summary is ONLY an unbroken run of lines that starts with "Changed:" and has at least one more label (Checked, Not checked, Left); it ends at the first blank line or any other line.
  const runs = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].fence || !/^\s*changed[ \t]*:/i.test(lines[i].text)) continue;
    let j = i; let labels = 1;
    // models often put each label in its own paragraph: one blank line is crossed only when the next line is a Checked / Not checked / Left label
    const gapLabel = (at) => !lines[at]?.text.trim() && !lines[at]?.fence && lines[at + 1] && !lines[at + 1].fence && /^\s*(?:checked|not checked|left)[ \t]*:/i.test(lines[at + 1].text);
    for (;;) {
      if (gapLabel(j + 1)) { j += 2; labels += 1; continue; }
      if (!(j + 1 < lines.length && !lines[j + 1].fence && lines[j + 1].text.trim() && !/^\s*changed[ \t]*:/i.test(lines[j + 1].text) && (LABEL.test(lines[j + 1].text) || UNDER.test(lines[j + 1].text)))) break;
      j += 1; if (LABEL.test(lines[j].text)) labels += 1;
    }
    if (labels >= 2) runs.push({ i, j });
    i = j;
  }
  if (runs.length < 2) return raw;
  // an earlier "Left: <something not done>" goes only if the last summary says it too; "Left: nothing" always goes. A list after Left: goes or stays as a whole.
  const leftBlocks = (run) => {
    const out = [];
    for (let k = run.i; k <= run.j; k += 1) {
      if (!/^\s*left[ \t]*:/i.test(lines[k].text)) continue;
      let e = k;
      while (e + 1 <= run.j && !LABEL.test(lines[e + 1].text)) e += 1;
      out.push({ i: k, j: e, text: lines.slice(k, e + 1).map((l) => l.text).join('\n').replace(/^\s*left[ \t]*:/i, '') });
    }
    return out;
  };
  // items of a Left block, compared ignoring case, spaces and end punctuation: the same item in the last Left, or nothing at all
  const items = (t) => String(t).split('\n').map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[\s.,;:!?]+$/, '')).filter(Boolean);
  const sayingNothing = (t) => !t.trim() || /^\s*(?:nothing|none|n\/a|no(?:thing)? (?:left|else))\b[\s.!]*$/i.test(t);
  const lastItems = new Set(leftBlocks(runs.at(-1)).flatMap((x) => items(x.text)));
  const saidAgain = (t) => { const mine = items(t); return mine.length > 0 && mine.every((x) => lastItems.has(x)); };
  const cuts = [];
  for (const run of runs.slice(0, -1)) {
    const keep = new Set();
    for (const blk of leftBlocks(run)) if (!sayingNothing(blk.text) && !saidAgain(blk.text)) for (let k = blk.i; k <= blk.j; k += 1) keep.add(k);
    let from = null;
    for (let k = run.i; k <= run.j + 1; k += 1) {
      if (k <= run.j && !keep.has(k)) { if (from === null) from = k; continue; }
      if (from !== null) { cuts.push([lines[from].from, lines[k - 1].to + (raw[lines[k - 1].to] === '\n' ? 1 : 0)]); from = null; }
    }
  }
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
