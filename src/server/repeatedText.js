/**
 * v0.1.20 (live test 00): the final summary appeared twice in the chat. After the app sent a reply back (the open-steps, the "check your work" or the
 * "save the files" nudge), the model wrote its summary again, and both copies were part of the one reply.
 * A paragraph of real length (80+ characters) that appears again later in the same reply is kept once, at its LAST place (the later one is the one written after the nudge).
 * Short lines, headings, list items and code fences are never touched.
 */
const MIN = 80;
/** v0.1.21: "Changed: / Checked: / Left:" short paragraphs written 2 or 3 times in one reply: only the last group stays (the short ones were under the length rule above). */
function dropEarlierSummaries(raw) {
  const parts = raw.split(/(\n{2,})/);
  let fenced = false;
  const isPart = parts.map((p, i) => { if (/^\s*```/.test(p)) fenced = !fenced; return i % 2 === 0 && !fenced && SUMMARY_PART.test(p); });
  let last = -1;
  parts.forEach((p, i) => { if (isPart[i] && SUMMARY_FIRST.test(p)) last = i; });
  if (last <= 0 || !parts.some((p, i) => i < last && isPart[i] && SUMMARY_FIRST.test(p))) return raw;
  const out = [];
  parts.forEach((p, i) => { if (i < last && isPart[i]) { out.pop(); return; } out.push(p); }); // an earlier summary paragraph goes, with the gap before it
  const result = out.join('').replace(/^\n+/, '');
  return result.trim() ? result : raw;
}
const norm = (p) => p.replace(/\s+/g, ' ').trim().toLowerCase();
const SUMMARY_PART = /^\s*(?:changed|checked|not checked|left)\s*:/i;
const SUMMARY_FIRST = /^\s*changed\s*:/i;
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
