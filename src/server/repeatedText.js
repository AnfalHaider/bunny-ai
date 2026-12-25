/**
 * v0.1.20 (live test 00): the final summary appeared twice in the chat. After the app sent a reply back (the open-steps, the "check your work" or the
 * "save the files" nudge), the model wrote its summary again, and both copies were part of the one reply.
 * A paragraph of real length (80+ characters) that appears again later in the same reply is kept once, at its LAST place (the later one is the one written after the nudge).
 * Short lines, headings, list items and code fences are never touched.
 */
const MIN = 80;
// v0.1.21: a closing summary written 2 to 4 times in one reply keeps one group, the last; nothing only an earlier group says is lost.
const GROUP = /(?:(?<![^\n.!?)"'’`*_])|(?=Not checked\s*:[^\n]*\n\s*Changed\s*:))[ \t]*(?:Not checked\s*:[^\n]*\n\s*)?Changed\s*:/gi; // `\n\s*` (not `\n+\s*`): the two both match a newline, which made a run of newlines quadratic
const GLUED = /(?<=[a-z]|(?<![^\n.!?)"'’`*_ \t])(?:Left|Checked|Changed)[ \t]*:)Changed\s*:/g; // also an EMPTY heading running straight into the next group ("Left:Changed:"); a heading only at a line start counts
const PART = /(?<![^\n.!?)"'’`*_])[ \t]*(Not checked|Changed|Checked|Left)\s*:/gi;
const EMPTYISH = /^(?:nothing|none(?! of)|n\/a|no (?:further|more|other|open|remaining|pending)\b)/i;
const words = (t) => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 4 || /\d/.test(w));
// a file name, a number, an amount: kept whatever the percentage
const SIG = /[\p{L}\p{N}]+(?:[._/-][\p{L}\p{N}]+)+|[\p{L}]*\p{N}[\p{L}\p{N}]*/gu;
// SIG is quadratic on one long unbroken word: it is run word by word, and a "word" over 200 characters is skipped (it is no file name or number)
const sig = (t) => { const out = []; for (const run of t.toLowerCase().match(/[\p{L}\p{N}._/-]+/gu) ?? []) if (run.length <= 200) out.push(...(run.match(SIG) ?? [])); return out; };
// v0.1.23: a failure stated in an earlier group must survive the fold: it is never "covered" by a later group that states no failure ("tests failed" then "tests passed" share most words)
const FAILS = /\b(?:fail(?:s|ed|ing|ure|ures)?|errors?|broken|crash\w*|not|never|cannot|missing)\b|n['’]t\b/i; // a negation counts: "does not work", "did not pass" (an extra "Earlier:" is the cheaper mistake)
const hasFail = (x) => FAILS.test(String(x).replace(/\b(?:0|no|zero|without)\s+(?:\w+\s+)?(?:fail\w*|errors?)\b/gi, ''));
const covered = (t, ref, need) => { if (hasFail(t) && !hasFail(ref)) return false; return covered0(t, ref, need); };
const covered0 = (t, ref, need) => { const have2 = new Set(sig(ref)); if (sig(t).some((x) => !have2.has(x))) return false; const w = words(t); const have = new Set(words(ref)); return !w.length || w.filter((x) => have.has(x)).length / w.length >= need; };
function readGroup(span) {
  const g = { 'Not checked': '', Changed: '', Checked: '', Left: '' }; const stray = [];
  const heads = [...span.matchAll(PART)];
  heads.forEach((h, i) => {
    const [first, ...rest] = span.slice(h.index + h[0].length, heads[i + 1]?.index ?? span.length).trim().split(/\n\s*\n/);
    const key = Object.keys(g).find((k) => k.toLowerCase() === h[1].toLowerCase());
    g[key] = `${g[key]} ${first}`.trim(); if (rest.join('').trim()) stray.push({ key, text: rest.join('\n\n').trim() });
  });
  return { g, stray };
}
// where "Bunny's check:" starts, with the blanks before it (the old /\n*[ \t]*Bunny's check:/ search was quadratic on a long run of newlines)
function checkStart(span) { let j = span.indexOf("Bunny's check:"); if (j < 0) return -1; while (j > 0 && (span[j - 1] === ' ' || span[j - 1] === '\t')) j--; while (j > 0 && span[j - 1] === '\n') j--; return j; }
function dropEarlierSummaries(raw) {
  const starts = [...new Set([...raw.matchAll(GROUP), ...raw.matchAll(GLUED)].map((m) => m.index))].sort((a, b) => a - b);
  if (starts.length < 2 || starts.length > 20) return raw; // the fold is for a summary written 2 to 4 times; thousands of groups would make the merge below quadratic
  if (/^[ \t]*(?:```|~~~)/m.test(raw.slice(starts[0]))) return raw; // a code block at or after the first group: leave the whole reply alone
  const spans = starts.map((s, i) => raw.slice(s, starts[i + 1]));
  const cut = checkStart(spans.at(-1)); const tail = cut >= 0 ? spans.at(-1).slice(cut).trim() : '';
  if (cut >= 0) spans[spans.length - 1] = spans.at(-1).slice(0, cut);
  const groups = spans.map(readGroup);
  if (groups.filter((x) => Object.values(x.g).filter(Boolean).length >= 2).length < 2) return raw;
  if (groups.slice(0, -1).some((x) => x.stray.some(({ text: p }) => /^[\p{L}\p{N}][^\n]{2,59}$/u.test(p) && !/[.!?:)"}]$/.test(p)))) return raw; // a short heading before the next group ("File b.js"): different items, not repeats
  const last = groups.at(-1);
  const leftOver = []; // paragraphs that followed an earlier field which was not carried: kept, after the closing group (never in front of the whole reply)
  for (const { g, stray } of groups.slice(0, -1)) {
    const carried = new Set();
    for (const [key, t] of Object.entries(g)) {
      if (!t || (EMPTYISH.test(t) && t.length < 80) || covered(t, Object.values(last.g).join(' '), key === 'Left' ? 0.75 : 0.6)) continue;
      // said as an earlier statement and as its own sentence, with the paragraphs that followed it in that group (a list of what failed), never glued on
      const more = stray.filter((x) => x.key === key); more.forEach((m) => carried.add(m));
      const mine = Boolean(last.g[key]); // nothing to set it against (the last group has no such part): it is simply kept
      last.g[key] = `${mine ? `${last.g[key]} Earlier: ` : ''}${[t, ...more.map((m) => m.text)].join('\n\n')}`.trim();
    }
    leftOver.push(...stray.filter((x) => !carried.has(x)).map((x) => x.text));
  }
  const body = Object.entries(last.g).filter(([, t]) => t).map(([k, t]) => `${k}: ${t}`).join('\n\n');
  return [raw.slice(0, starts[0]).trimEnd(), body, ...last.stray.map((x) => x.text), ...leftOver, tail].filter(Boolean).join('\n\n');
}
const norm = (p) => p.replace(/\s+/g, ' ').trim().toLowerCase();
export function dropRepeatedParagraphs(text) {
  const whole = String(text ?? ''); if (whole.length > 100000) return whole; // a reply this long is returned as it is: no pass over it may freeze the app
  const raw = dropEarlierSummaries(whole);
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