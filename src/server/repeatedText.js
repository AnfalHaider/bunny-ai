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
// v0.1.23: an earlier statement that a file is missing is dropped when that file was saved after the statement and is on disk now (the caller passes only such files, as { p: path inside the work folder, size }).
// The record decides, never the wording alone, and the named file must be the SUBJECT of the statement: the clause starts with it and the absence phrase follows at once ("out/qa.md does not exist", "the file out/qa.md was not found",
// "I could not find out/qa.md", "the out folder is empty"). "out/qa.md is missing the VAT row", "section two of out/qa.md is empty", "alt text is missing in index.html" are about something else and stay.
const slashes = (x) => String(x).replace(/[`*]/g, '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
const NAME = String.raw`((?:[\w.-]+\/)*[\w-]+\.[a-z][a-z0-9]{0,7})`;
const OPEN = String.raw`^(?:(?:the|a|an)\s+)?(?:(?:file|report|document)\s+)?`; const WHERE = String.raw`(?:\s+(?:in|from)\s+the\s+(?:workspace|folder|directory|project))?$`;
const SUBJECT = new RegExp(`${OPEN}${NAME}(?:\\s+file)?\\s+(?:(?:does not|doesn't|did not|didn't|do not|don't)\\s+(?:exist|appear)|(?:was|were|is|are)\\s+not\\s+(?:found|created|written|saved)|could not be (?:found|located)|(?:was|were|is|are)\\s+(missing|empty))${WHERE}`);
const COULD_NOT = new RegExp(`^(?:i\\s+|we\\s+)?(?:could not|couldn't|cannot|can't|did not|didn't)\\s+(?:find|locate)\\s+(?:the\\s+)?(?:(?:file|report|document)\\s+)?${NAME}${WHERE}`);
const NOTHING_TO = new RegExp(`^nothing was written to ${NAME}$`);
const FOLDER_EMPTY = /^(?:the\s+)?([\w.-]+(?:\/[\w.-]+)*)\/?\s+(?:folder|directory)\s+(?:is|was)\s+empty$/;
const entryOf = (e) => (typeof e === 'string' ? { p: slashes(e), size: undefined } : { p: slashes(e.p), size: e.size });
/** The files an absence statement is about when it is a stale one (every file it names is saved and there now), else null. */
function staleAbsence(sentence, exist) {
  const text = slashes(sentence).replace(/\[\d+\]/g, ' '); const pieces = [text.replace(/\([^)]*\)/g, ' '), ...[...text.matchAll(/\(([^)]*)\)/g)].map((m) => m[1])].map((x) => x.replace(/\s+/g, ' ').trim().replace(/[.!?;,:]+$/, '').trim()).filter(Boolean);
  if (!pieces.length) return null;
  const find = (f) => exist.find((e) => e.p === f || (f.includes('/') ? e.p.endsWith(`/${f}`) : e.p.split('/').pop() === f));
  const names = [];
  for (const c of pieces) {
    let m; let ok = false;
    if ((m = SUBJECT.exec(c))) { const e = find(m[1]); ok = Boolean(e) && (m[2] !== 'empty' || (e.size ?? 0) > 0); if (ok) names.push(m[1]); }
    else if ((m = COULD_NOT.exec(c)) || (m = NOTHING_TO.exec(c))) { ok = Boolean(find(m[1])); if (ok) names.push(m[1]); }
    else if ((m = FOLDER_EMPTY.exec(c))) { ok = exist.some((e) => e.p.startsWith(`${m[1]}/`) || e.p.includes(`/${m[1]}/`)); if (ok) names.push(m[1]); }
    if (!ok) return null;
  }
  return names;
}
// the clause after a dropped one goes with it only when it is WHOLLY the question whether to create that same file, from the first word to the end ("clarification is needed on whether to create it or provide its contents"); anything more stays
const ASKS_TO_CREATE = (c, names) => {
  const t = slashes(c).trim().replace(/[.!?]+$/, '').trim(); const m = /^(?:clarification is needed on )?(?:whether|if) (?:to|i should|you want me to) (?:create|write) (it|the file|that file|((?:[\w.-]+\/)*[\w-]+\.[a-z][a-z0-9]{0,7}))(?: or provide its contents)?$/.exec(t);
  return Boolean(m) && (!m[2] || names.includes(m[2]));
};
function dropStale(text, exist) { // only the sentences it drops are cut; the rest is returned exactly as it was
  const parts = text.split(/((?<=[.!?])\s+|;\s+)/); // sentences at even places, the gaps between them at odd places
  let any = false; const out = []; let last = null; // last: the files of the sentence dropped just before, and whether a ";" follows it
  for (let i = 0; i < parts.length; i += 2) {
    const names = parts[i].trim() ? staleAbsence(parts[i], exist) : null; const followsSemi = i > 0 && /^;/.test(parts[i - 1]);
    if (names || (last && followsSemi && ASKS_TO_CREATE(parts[i], last))) { any = true; last = names ?? last; continue; }
    last = null;
    if (out.length) out.push(parts[i - 1]);
    out.push(parts[i]);
  }
  return any ? out.join('').trim() : text;
}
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
function dropEarlierSummaries(raw, nowExist = []) {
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
    for (const [key0, t0] of Object.entries(g)) {
      const key = key0; const t = nowExist.length ? dropStale(t0, nowExist) : t0;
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
export function dropRepeatedParagraphs(text, { nowExist = [] } = {}) {
  const whole = String(text ?? ''); if (whole.length > 100000) return whole; // a reply this long is returned as it is: no pass over it may freeze the app
  const raw = dropEarlierSummaries(whole, nowExist.map(entryOf));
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