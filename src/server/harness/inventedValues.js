/**
 * v0.1.23 C: values in a written document that stand nowhere in what the request said or what was really read. Code, no model: dates, numbers and names (after a word that introduces a person).
 * Made to be QUIET: a value worked out from what was read (a sum, another way of writing the same date) is the model's to explain, so the wording of the nudge allows it.
 * Never listed: today's date, headings, ordinary capitalised words, list numbers, times of day, bare years, ids stuck to letters (Q5), very long numbers, anything near the words secret/password/token/key.
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const monthNo = (w) => MONTHS.indexOf(String(w).slice(0, 3).toLowerCase()) + 1;
const SECRETY = /\b(?:secret|passw\w*|token|api[ _-]?key|private[ _-]?key|bearer|credential)\b|\bsk-[\w-]{8,}|[A-Za-z0-9+/_-]{28,}/i;
// 8 January 2027 | 8 Jan | Jan 8, 2027 | 2026-12-23 | 23/12(/2026)
const DATE_RES = [
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\b(?:,?\\s+(\\d{4}))?`, 'gi'), pick: (m) => [monthNo(m[2]), Number(m[1])] },
  { re: new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'gi'), pick: (m) => [monthNo(m[1]), Number(m[2])] },
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, pick: (m) => [Number(m[2]), Number(m[3])] },
  { re: /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, pick: (m) => (Number(m[2]) > 12 ? [Number(m[1]), Number(m[2])] : [Number(m[2]), Number(m[1])]) },
];
const dKey = (mo, d) => `${mo}-${d}`;
function dates(text) {
  const found = []; let rest = String(text);
  for (const { re, pick } of DATE_RES) {
    rest = rest.replace(re, (...m) => { const [mo, d] = pick(m); if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) found.push({ key: dKey(mo, d), shown: m[0].trim() }); return ' '.repeat(m[0].length); });
  }
  return { found, rest };
}
const NUM = /(?<![\w./:-])(\$|€|£)?(\d[\d,]*(?:\.\d+)?)(%)?(?![\w:/-]|\.\d)/g;
const numKey = (n) => String(n).replace(/,/g, '').replace(/^0+(?=\d)/, '');
function numbers(textNoDates) {
  const out = [];
  for (const line of String(textNoDates).split('\n')) {
    if (/^\s*#{1,6}\s/.test(line) || SECRETY.test(line)) continue; // a heading; a line that talks about secrets
    const body = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''); // a list number is not a value
    for (const m of body.matchAll(NUM)) {
      const digits = m[2].replace(/[,.]/g, '');
      if (digits.length > 11) continue; // an id, a card, a phone number: never quoted
      if (m[3]) continue; // a percentage is nearly always worked out (about half = 50%)
      const hasUnit = Boolean(m[1]);
      if (!hasUnit && m[2].replace(/,/g, '').length < 2) continue; // a lone digit is too ordinary
      if (!hasUnit && /^(?:19|20)\d{2}$/.test(m[2])) continue; // a bare year
      out.push({ key: numKey(m[2]), shown: m[0].trim() });
    }
  }
  return out;
}
const STOP = new Set(['None', 'Unknown', 'Unassigned', 'Todo', 'Done', 'Open', 'Blocked', 'Pending', 'Waiting', 'Ready', 'Started', 'Review', 'Approved', 'Owner', 'Status', 'Task', 'Next', 'Notes', 'Team', 'Release', 'Builder', 'Design', 'Legal', 'Finance', 'Support', 'Yes', 'No', 'All', 'Everyone', 'Owner', 'Me', 'You', 'Tbd', 'Nobody', 'Someone', 'Not', 'Description', 'Added', 'Column', 'Role', 'Roles', 'Name', 'Title', 'Priority', 'Date', 'Item', 'Items', 'Type', 'Summary', 'Source', 'Sources', 'Changed', 'Left', 'Checked', 'Updated', 'Created', 'Id', 'Task', 'Tasks', 'Dependency', 'Depends', 'Approve', 'Approval', 'Approvals', 'Reject', 'Rejected', 'Decision', 'Action', 'Actions', 'Deadline', 'Due', 'Blockers', 'Blocker', 'Progress', 'Complete', 'Completed', 'Hold', 'Redo', 'Redone', 'Needs', 'Assignee', 'Assigned', 'Comment', 'Comments', 'Reason', 'Why', 'Result', 'Outcome', 'Risk', 'Risks']);
const CUE = /\b(?:owner|assigned to|assignee|assignees|lead|reviewer|approver|approved by|owned by|contact|cc)\b\W{0,3}(?:is\s+)?([A-Za-z][a-z]{2,14})\b/gi;
/** A table's header row (the line right above its |---| separator): its words are column titles, never names. */
const headerRow = (lines, k) => /\|/.test(lines[k]) && /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[k + 1] ?? '');
function names(doc) {
  const out = [];
  const lines = String(doc).split('\n');
  for (let k = 0; k < lines.length; k += 1) { const line = lines[k];
    if (/^\s*#{1,6}\s/.test(line) || SECRETY.test(line)) continue;
    for (const m of line.matchAll(CUE)) if (/^[A-Z]/.test(m[1]) && !STOP.has(m[1])) out.push({ key: m[1].toLowerCase(), shown: m[1] });
    // a table cell holding one capitalised word (a person's name in an "owner" column)
    if (/\|/.test(line) && !/^\s*\|?\s*:?-{2,}/.test(line) && !headerRow(lines, k)) for (const cell of line.split('|')) { const c = cell.trim(); if (/^[A-Z][a-z]{2,14}$/.test(c) && !STOP.has(c)) out.push({ key: c.toLowerCase(), shown: c }); }
  }
  return out;
}
const words = (text) => new Set(String(text).toLowerCase().match(/[a-z][a-z'-]{1,}/g) ?? []);

/**
 * @param {{ doc: string, haystack: string, today?: Date, max?: number }} a  doc: the written document; haystack: the request and everything really read
 * @returns {string[]} at most `max` values (as written in the document) that stand nowhere in the haystack
 */
export function inventedValues({ doc, haystack, today = new Date(), max = 5 }) {
  const clean = (x) => String(x ?? '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\[[^\]\n]{0,40}\]/g, ' ').replace(/\blines?\s+\d[\d,\s-]*/gi, ' '); // other dashes written as "-"; a reference such as [10] or "line 6,8" is a pointer, not a value
  const D = clean(doc); const H = String(haystack ?? '').replace(/[\u2010-\u2015\u2212]/g, '-');
  const seenDates = dates(H); const hayDates = new Set(seenDates.found.map((f) => f.key));
  const hayNums = new Set(numbers(seenDates.rest).map((n) => n.key));
  for (const m of H.matchAll(/\d[\d,]*(?:\.\d+)?/g)) hayNums.add(numKey(m[0])); // every number the sources hold, however it is written there
  const hayWords = words(H);
  const nowKey = dKey(today.getMonth() + 1, today.getDate());
  const out = []; const seen = new Set();
  const add = (kind, key, shown) => { const id = `${kind}:${key}`; if (seen.has(id)) return; seen.add(id); out.push(shown); };
  const d = dates(D);
  for (const f of d.found) if (!hayDates.has(f.key) && f.key !== nowKey) add('d', f.key, f.shown);
  for (const n of numbers(d.rest)) if (!hayNums.has(n.key)) add('n', n.key, n.shown);
  for (const n of names(D)) if (!hayWords.has(n.key)) add('w', n.key, n.shown);
  return out.slice(0, max);
}
