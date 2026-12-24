/**
 * v0.1.20 piece C: typed limits, enforced. A plain "do not change / modify / edit / fix / touch X", "do not write code", "do not run commands" or "read-only" in the person's OWN typed message becomes a per-chat
 * limit the server enforces on every file write and on commands that write files. Security's FAIL at cde7a4af (F1, F2) is what this file answers:
 *   F1  the check runs on the path that WILL be written (workspace.canon: links and junctions resolved, ".." applied), with NTFS aliases removed segment by segment (a ":stream", trailing dots and spaces), and while
 *       a limit is on a short name (PACKAG~1.JSO) is refused, as is a path that cannot be worked out (canon null or false);
 *   F2  only messages the person typed in the window count (origin 'person'): never a schedule, a paired device, a file, a page or a tool result. Pasted text in the person's own message does count (said in the help).
 * A limit is lifted only by the person's typed lifting words, or the chip's Lift; a model call never lifts or loosens it (set_limits only tightens, and only with words the person typed).
 * v0.1.21 piece L6 (the owner's go, 2026-12-22: "Yes, fix it"): "anything else / nothing else / only that" protects everything EXCEPT the files the same message asks to change or create (a file only named to be read, or named
 * with its own "don't", stays protected; "don't change anything", "read only" and "no edits" still protect everything). A noun like "the log" is resolved to a file only when exactly one file in the folder fits
 * (limits.js does that); otherwise the model is told to ask. A question card the PERSON answers (Yes) lifts the limit for the files that question names, those only; a model's text, a file, a page or an automatic answer never does.
 * It is a guard rail, not a sandbox: a program Bunny runs can still change files in ways no command text shows. The chip says so.
 */
import { namedOutputs, safeRelative } from './namedOutputs.js';

const NO_CHANGE = /\b(?:do\s*not|don'?t|dont|never|must\s*not|mustn'?t|may\s*not|not\s+allowed\s+to|no\s+need\s+to)\s+(?:go\s+and\s+|try\s+to\s+|ever\s+)?(change|modify|edit|fix|touch|rewrite|alter|overwrite|refactor|write\s+to|update)\b((?:[^.\n]|\.(?=\w)){0,80})/i;
const NO_CODE = /\b(?:do\s*not|don'?t|dont|never)\s+(?:write|create|add|generate)\s+(?:any\s+)?(?:new\s+)?code\b/i;
const NO_COMMANDS = /\b(?:do\s*not|don'?t|dont|never)\s+(?:run|execute)\s+(?:any\s+)?(?:commands?|scripts?|programs?)\b/i;
const READ_ONLY = /\bread[\s-]?only\b/i;
// L6: "anything else" and its kin. An object that holds one of these (and nothing broad besides) is an "except what I asked you to change" limit, not a "change nothing" limit.
const ELSE_PHRASE = /\b(?:anything|everything|any\s*thing)\s+(?:else|other)\b|\bany\s+other\s+\w+|\b(?:all\s+)?(?:the\s+)?rest(?:\s+of\s+(?:the\s+)?(?:files?|folder|project|code|repo\w*|things|stuff|work))?\b|\b(?:all\s+)?(?:the\s+)?other\s+(?:files?|things?|stuff|code)\b/gi;
const EXTRA_ELSE_BASE = /\b(?:nothing\s+else|(?:touch|change|edit|modify|alter|update)\s+nothing\s+else|(?:only|just)\s+(?:(?:change|edit|touch|update|modify|write\s+to)\s+)?(?:that|those|it|them|this|these)\b|nothing\s+else\s+(?:should|must|may|is\s+to|needs?\s+to)\s+(?:be\s+)?(?:change[ds]?|touch(?:ed)?|edit(?:ed)?|modif(?:y|ied))|(?:everything|anything|the\s+rest)\s+else\s+(?:stays?|remains?)|leave\s+(?:everything|anything|the\s+rest(?:\s+of\s+(?:the\s+)?(?:files?|folder|project|code))?|the\s+other\s+files?)(?:\s+else)?\s+(?:alone|untouched|as\s+(?:it\s+is|is)))/i;
const FILEISH = '[\\w@\\-]+(?:[\\\\/][\\w@.\\-]+)*\\.[a-z0-9]{1,5}\\b';
const ONLY_FILE = `\\bonly\\s+(?:change|edit|touch|update|modify|fix|write\\s+to)\\s+(?:(?:the|a|an)\\s+)?(?:[\\w-]+\\s+){0,3}?(?:(?:in|inside|within|of|to)\\s+(?:the\\s+)?(?:file\\s+)?)?${FILEISH}|${FILEISH}\\s+only\\b`;
const EXTRA_ELSE = new RegExp(`${EXTRA_ELSE_BASE.source}|${ONLY_FILE}`, 'i');
// "don't change the html / the css / the json / the tests": a kind of file, not a name
const KIND_EXT = { html: ['html', 'htm'], htm: ['html', 'htm'], css: ['css', 'scss'], scss: ['css', 'scss'], javascript: ['js', 'mjs', 'cjs', 'jsx'], js: ['js', 'mjs', 'cjs', 'jsx'], jsx: ['js', 'mjs', 'cjs', 'jsx'], typescript: ['ts', 'tsx'], ts: ['ts', 'tsx'], tsx: ['ts', 'tsx'], json: ['json'], markdown: ['md', 'markdown'], md: ['md', 'markdown'], yaml: ['yml', 'yaml'], yml: ['yml', 'yaml'], xml: ['xml'], sql: ['sql'], python: ['py'], py: ['py'] };
const KIND_RE = /\b(?:the\s+|all\s+(?:the\s+)?|any\s+)?(html?|css|scss|javascript|js|jsx|typescript|tsx?|json|markdown|md|ya?ml|xml|sql|python|py)(?:\s+(?:files?|code|stuff))?\b/gi;
const TESTS_RE = /\b(?:the\s+|all\s+(?:the\s+)?|any\s+)?(?:unit\s+|existing\s+)?(?:tests?|test\s+files?|specs?)(?:\s+files?)?\b/gi;
const PART_RE = /\bonly\s+(?:change|edit|touch|update|modify|fix)\s+(?:the\s+)?([a-z][a-z -]{1,30}?)\s+(?:in|inside|within|of)\s+(?:the\s+)?(?:file\s+)?[\w@\-\\/.]+\.[a-z0-9]{1,5}\b/i;
const isTestPath = (p) => /(?:^|\/)(?:tests?|__tests__|specs?)\//.test(p) || /\.(?:test|spec)\.[a-z0-9]+$/.test(p);
function kinds(text) { const bare = String(text).replace(FILE_TOKEN, ' '); const exts = [...bare.matchAll(KIND_RE)].flatMap((k) => KIND_EXT[k[1].toLowerCase()] ?? []); const tests = new RegExp(TESTS_RE.source, 'i').test(bare); return { exts, tests, residue: bare.replace(KIND_RE, ' ').replace(TESTS_RE, ' ') }; }
const CLAUSE_SPLIT = /(?<=[.!?])\s+|\n+|;\s*|,\s*(?=(?:but\s+|and\s+|then\s+)?(?:please\s+)?(?:do\s*not|don'?t|dont|never|nothing\s+else|touch\s+nothing|change\s+nothing|leave\b|only\b|just\b|instead\b))|\s+(?:and|but|then)\s+(?=(?:please\s+)?(?:do\s*not|don'?t|dont|never|nothing\s+else|touch\s+nothing|change\s+nothing|leave\b|only\b))/i;
const POSITIVE = /\b(?:update|edit|change|modify|fix|rewrite|revise|amend|correct|add|append|create|write|make|save|put|rename|delete|remove|replace|insert|record|log|mark|tick|adjust|tweak|patch|extend|fill|complete|tidy|reword)\b/i;
const NEGATED = /\b(?:do\s*not|don'?t|dont|never|must\s*not|mustn'?t|may\s*not|no\s+need\s+to|nothing\s+else|anything\s+else|everything\s+else|read[\s-]?only)\b/i;
const READ_ROLE = /\b(?:from|using|based\s+on|according\s+to|per|against|read|reading|see|check(?:ing)?|reference|refer(?:ring)?\s+to|compare[ds]?\s+(?:with|to)|as\s+in|like\s+in|copy(?:ing)?\s+from|taken\s+from|take\s+from)\b/i;
const EXCEPT = /\b(?:but|except|apart\s+from|other\s+than|besides)\s+((?:[^.\n]|\.(?=\w)){0,120})/i;
const EXCEPT_ELSE = /\b(?:else|other\s+\w+|the\s+rest)\b[^.\n]{0,40}?\b(?:but|except|apart\s+from|other\s+than|besides)\s+((?:[^.\n]|\.(?=\w)){0,120})/i;
const NOUN_AFTER = /\b(?:update|edit|change|modify|fix|rewrite|revise|amend|correct|add\b[^.\n]{0,40}?\b(?:to|in|into|on)|append\b[^.\n]{0,40}?\bto|put\b[^.\n]{0,40}?\b(?:in|into|on)|record\b[^.\n]{0,40}?\b(?:in|on)|log\b[^.\n]{0,40}?\b(?:in|to))\s+(?:the|my|our)\s+([a-z][a-z-]{1,20})\b(?!\.\w)/gi;
const GENERIC_NOUN = new Set(['file', 'files', 'folder', 'folders', 'code', 'document', 'doc', 'docs', 'documents', 'text', 'line', 'lines', 'section', 'thing', 'things', 'rest', 'other', 'new', 'project', 'app', 'page', 'bug', 'issue', 'test', 'tests', 'function', 'class', 'list', 'item', 'items', 'entry', 'entries', 'note', 'notes', 'one', 'same', 'following', 'above', 'below', 'end', 'top', 'bottom', 'start', 'beginning', 'repo', 'repository', 'source', 'sources', 'work', 'job', 'task', 'step', 'steps', 'change', 'changes', 'result', 'results', 'output', 'report', 'typo', 'typos', 'error', 'errors', 'mistake', 'mistakes', 'header', 'headers', 'footer', 'footers', 'title', 'titles', 'heading', 'headings', 'wording', 'spelling', 'style', 'styles', 'colour', 'colours', 'color', 'colors', 'layout', 'text', 'copy', 'comment', 'comments', 'name', 'names', 'value', 'values', 'version', 'number', 'numbers', 'link', 'links', 'image', 'images', 'button', 'buttons', 'menu', 'logic', 'problem', 'problems', 'thing', 'part', 'parts', 'way', 'default', 'defaults']);
const LIFT = /\b(?:you\s+(?:can|may)\s+(?:now\s+)?(?:go\s+ahead\s+and\s+)?(?:change|edit|modify|fix|write|update)|go\s+ahead\s+and\s+(?:change|edit|modify|fix|update)|it'?s\s+(?:ok|okay|fine)\s+to\s+(?:change|edit|modify|fix|update)|you\s+are\s+allowed\s+to\s+(?:change|edit|modify|fix)|lift\s+(?:the|that)\s+(?:limit|rule|restriction))\b/i;
const BROAD = /\b(?:any|all|the|my|our|this|that|these)?\s*(?:source(?:\s+code)?|code|files?|anything|everything|the\s+app|app|project|repo(?:sitory)?|folder|program|sources|codebase|implementation)\b/i;
const FILE_TOKEN = /[\w@.\-\\/]*[\\/][\w@.\-\\/]*|(?<![\w@.\-\\/])\.(?!(?:js|mjs|cjs|ts|tsx|jsx|json|md|markdown|py|php|css|scss|html?|ya?ml|toml|cfg|ini|txt|csv|sql|rb|go|rs|java|cs|xml|exe|dll|bat|cmd|sh|ps1|log)(?![\w-]))[a-z_][\w-]*(?:\.[\w-]+)*(?![\w-])|[\w@\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|php|css|html|yml|yaml|toml|env|cfg|ini|txt|csv|sql|rb|go|rs|java|cs)\b/gi;
export const CODE_EXT = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'php', 'rb', 'go', 'rs', 'java', 'cs', 'c', 'h', 'cpp', 'hpp', 'kt', 'swift', 'sh', 'ps1', 'bat', 'cmd', 'vue', 'svelte', 'sql', 'html', 'css', 'scss', 'lua', 'pl', 'r', 'dart']);

const clean = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const mergeOutputs = (a, b) => ({ folders: [...new Set([...a.folders, ...b.folders])].slice(0, 12), files: [...new Set([...a.files, ...b.files])].slice(0, 12) });
const emptyOutputs = () => ({ folders: [], files: [] });

/**
 * Fold the person's typed messages (oldest first) into a rule, starting from `rule` (null, or the rule kept on the session record).
 * @returns {null | { broad: boolean, protect: string[], outputs: { folders: string[], files: string[] }, quote: string, noCode: boolean, noCommands: boolean }}
 */
// Every "don't touch X" in the message protects X, wherever it comes (before or after a "don't touch anything else"): "Fix app.js, don't touch anything else, and don't touch config.json"
// v0.1.21 (the owner's go, 2026-12-23, "Yes, fix both"): "Don't touch the board itself yet: put what you find in out/cleanup.md" - the colon (or a dash) ends the "don't" ONLY when what follows is an
// instruction to write or do something. A list ("Don't touch these: a.js, b.js", "Don't change the following: src/x.js") is not cut. Files in the instruction part stay protected UNLESS the instruction asks to write them.
const INSTRUCTION = /^(?:please\s+|just\s+|instead,?\s+|then\s+|also\s+)*(?:put|write|save|add|create|make|list|give|tell|show|report|summari[sz]e|note|record|log|run|check|read|use|leave|keep|say|send|explain|describe|look|find|do|ask|open|compare|review|produce|output|draft|append|store|collect|gather|reply|answer|print|update)\s+\S/i;
const LIST_INTRODUCER = /\b(?:these|those|following|below|listed)(?:\s+(?:files?|folders?|ones?|things?))?\s*$/i;
const AMBIGUOUS = /^(?:list|log|note|record|report|store|output|reply|answer|print)$/i;
const SEPARATOR = /:|,|\s[-\u2013\u2014]{1,2}\s|[\u2013\u2014]/g;
// ---- the instruction part of a "don't" (after the colon / dash / comma): EVERY file in it stays protected, except one that is plainly the place to write ----
const SPARE = "(?:leave|keep|skip|ignore|avoid|except|without|preserve|protect|never|not|no|nothing|none|cannot|cant|wont|refuse|stop|refrain|\\w+n['\\u2019]t|don['\\u2019]?t|dont|do\\s+not)";
const WRITE_V = "(?:put|write|save|create|update|edit|append|add|list|note|record|summari[sz]e|report|store|log|print|output|draft|give|send|make|fix|change|modify|rewrite|replace|delete|remove|rename|insert)";
const CLAUSE_AT = new RegExp(`;|(?:,|\\band\\b|\\bbut\\b|\\bthen\\b)\\s*(?=(?:also\\s+|please\\s+|then\\s+)*(?:${WRITE_V}|${SPARE})\\b)`, 'i');
const SPARE_RE = new RegExp(`\\b${SPARE}\\b|\\b(?:alone|untouched|unchanged)\\b|\\bas\\s+is\\b`, 'i');
const DEFER = /\b(?:later|after|once|until|tomorrow|tonight|next|soon|when|whenever|if|unless|before|eventually|someday|not\s+yet|for\s+now)\b/i;
const WRITE_OBJ = /\b(?:write|create|save|update|edit|append|add)\s+(?:(?:to|into)\s+)?(?:(?:the|a|an|new|file|my|our)\s+)*$/i; // "update README.md": the object of a write verb
const DEST = /\b(?:put|write|save|list|note|record|summari[sz]e|report|store|add|log|print|output|draft|give|send|append)\b[^\n]*\b(?:in|into|to|as|at)\s+(?:(?:the|a|an|file|folder)\s+)*$/i; // "put ... in out/x.md": the destination
/** The clauses of an instruction part. A leave/keep/skip/don't clause covers every file in it (up to the next verb); a clause that is put off ("later", "after I say so") opens nothing. */
function clausesOf(tail) { return String(tail).split(CLAUSE_AT).map((c) => c.trim()).filter(Boolean); }
/** The files of ONE clause that are plainly the place to write: the object of a write verb, or the destination after "in / into / to / as". Never one in a sparing or put-off clause. */
function openIn(clause) {
  if (SPARE_RE.test(clause) || DEFER.test(clause)) return [];
  const ms = [...clause.matchAll(FILE_TOKEN)]; const last = ms.at(-1); // at most ONE destination per clause: the last file, with nothing after it ("write a summary of the keys in .env to out/s.md" opens out/s.md only)
  return ms.filter((m) => { const before = clause.slice(0, m.index); return WRITE_OBJ.test(before) || (m === last && DEST.test(before) && /^[\s.,;!)"']*(?:(?:and|then|please|now|too|instead)[\s.,;!)"']*)*$/i.test(clause.slice(m.index + m[0].length))); }).map((m) => safeRelative(m[0])).filter(Boolean);
}
/** The text of the instruction part that can still limit a kind of file ("the css", "the tests", "any file"): every clause EXCEPT a plain write clause ("put the code in out/a.js"). Fails closed. */
function sparedPart(tail) { return clausesOf(tail).filter((c) => !openIn(c).length).join(' '); }
function splitInstruction(part) {
  for (const s of String(part).matchAll(SEPARATOR)) {
    const tail = part.slice(s.index + s[0].length).trim();
    const words = tail.split(/\s+/); const head = part.slice(0, s.index);
    if (s[0] === ',' && /\b(?:or|nor)\b/i.test(tail)) continue; // "Don't edit a.js, update b.js, or write to c.js": a list of things not to do, not an instruction
    if (LIST_INTRODUCER.test(head)) return { head: part, tail: '' }; // "these:", "the following:", "these files -": what follows is a list, never an instruction
    if (INSTRUCTION.test(tail) && !new RegExp('^' + FILE_TOKEN.source, 'i').test(words[0]) && !(AMBIGUOUS.test(words[0]) && new RegExp('^' + FILE_TOKEN.source, 'i').test(words[1] ?? ''))) return { head, tail };
  }
  return { head: part, tail: '' };
}
/** The files in the instruction part that stay protected: all of them, except those a plain write clause opens (see openIn). */
function keptFromTail(tail) {
  const shut = new Set();
  for (const c of clausesOf(tail ?? '')) { const open = new Set(openIn(c).map((f) => aliasFree(f).path)); for (const m of c.matchAll(FILE_TOKEN)) { const r = safeRelative(m[0]); if (r && !open.has(aliasFree(r).path)) shut.add(r); } }
  return [...shut];
}
/** "Don't touch the board itself yet: ..." -> the noun "board" (a file only when exactly one fits: limits.js). Only where the colon cut happened and the head names no file or kind. */
function protectNounsOf(text) {
  const t = String(text); const out = [];
  for (const m of t.matchAll(DONT_VERB)) {
    const { head, tail } = splitInstruction(t.slice(m.index + m[0].length, m.index + m[0].length + 160).split(/[\n;]|\.(?!\w)/)[0]);
    if (!tail || [...head.matchAll(FILE_TOKEN)].length) continue;
    const k = kinds(head); if (k.exts.length || k.tests || BROAD.test(k.residue)) continue;
    const n = /\b(?:the|my|our)\s+([a-z][a-z-]{1,20})\b(?!\.\w)/i.exec(head); const noun = n?.[1].toLowerCase(); if (noun && !GENERIC_NOUN.has(noun)) out.push(noun);
  }
  return [...new Set(out)].slice(0, 6);
}
// B: "change / touch / modify / edit nothing" as an instruction of its own (not "nothing else", not "if you change nothing", "nothing changed", "why does it change nothing?")
const CHANGE_NOTHING = /^(?:(?:please|and|but|just|then|so|also),?\s+)*(?:change|touch|modify|edit|alter)\s+nothing(?:\s+(?:at\s+all|here|yet|please))?(?:\s*[:,\u2013\u2014-]\s*|\s+)?(?:(?:no|zero|not\s+any)\s+(?:new\s+)?(?:edits?|changes?|code|writes?|writing|modifications?|files?)\b[,\s]*(?:and\s+)?)*[\s.!]*$/i;
/** Under "Change nothing" a path that is merely written in the message ("Review src/config.json") is not a place to write: only the files the message asks to write, and folders named with a save verb. */
const onlyAsked = (o, askedFiles) => ({ folders: o.folders, files: o.files.filter((f) => askedFiles.some((g) => aliasFree(g).path === aliasFree(f).path)) });
function changeNothing(text) {
  for (const c of String(text).split(/(?<=[.!?])\s+|\n+|;\s*|,\s*(?=(?:and|but|then|so)\s+)/)) { const s = c.trim(); if (s && !/\?\s*$/.test(s) && CHANGE_NOTHING.test(s)) return [s]; }
  return null;
}
const DONT_VERB = /\b(?:do\s*not|don'?t|dont|never|must\s*not|mustn'?t)\s+(?:touch|change|edit|modify|alter|overwrite|delete|remove|rewrite|update|write\s+to)\b/gi;
function namedProtect(text) {
  const out = []; const t = String(text); const hits = [...t.matchAll(DONT_VERB)];
  hits.forEach((m, i) => { // each "don't touch" owns the words up to the next one (or the end of its sentence)
    const from = m.index + m[0].length; const to = Math.min(hits[i + 1]?.index ?? t.length, from + 160);
    const whole = t.slice(from, to).split(/[\n;]|\.(?!\w)/)[0]; const { head: part, tail } = splitInstruction(whole);
    for (const r of keptFromTail(tail)) out.push(r);
    const cut = part.split(/,\s*(?:just|only|then|but|and|also|now|please|instead|so)\b|\s+(?:just|instead|but|except)\b|\b(?:except|apart\s+from|other\s+than|besides)\b/i)[0];
    for (const f of cut.matchAll(FILE_TOKEN)) { const r = safeRelative(f[0]); if (r) out.push(r); }
  });
  return out;
}
export function foldRule(rule, typed) {
  let r = rule ? stripResolved(structuredClone(rule)) : null;
  for (const raw of Array.isArray(typed) ? typed : []) {
    const text = String(raw ?? '');
    if (LIFT.test(text) && !NO_CHANGE.test(text)) { r = null; continue; }
    const ms = [...text.matchAll(new RegExp(NO_CHANGE.source, 'gi'))]; const m = ms[0] ?? null;
    const nothing = changeNothing(text); const extra = EXTRA_ELSE.exec(text); const code = NO_CODE.exec(text); const ro = READ_ONLY.exec(text); const nc = NO_COMMANDS.exec(text);
    if (!m && !extra && !code && !ro && !nc && !nothing) { if (r) r.outputs = mergeOutputs(r.outputs, namedOutputs(text)); continue; }
    // each "don't change X": is X "everything", or "anything else" (everything except what was asked to change), a kind of file ("the html", "the tests"), or named files?
    const per = ms.map((x) => {
      const object0 = x[2].split(/,\s*(?:just|only|then|but|and|also|now|please|instead|so)\b|\s+(?:just|instead)\s+/i)[0];
      // a kind, "tests" or a broad word that stands ONLY in the instruction part limits something only where the instruction spares it ("keep the css alone"); the head of the "don't" is read as before
      const sp0 = splitInstruction(object0); const object = sp0.tail && sp0.head.trim() ? `${sp0.head} ${sparedPart(sp0.tail)}` : object0;
      const hasElse = new RegExp(ELSE_PHRASE.source, 'i').test(object); const rest = object.replace(ELSE_PHRASE, ' ');
      const ex = hasElse ? EXCEPT.exec(rest) : null; const base = ex ? rest.slice(0, ex.index) : (hasElse ? rest : object);
      // "the .env file", "the file config.json": "file" right next to a name belongs to that name. Any other "file(s)" ("any file", "all files") still reads as everything.
      const named = base.replace(new RegExp(`(${FILE_TOKEN.source})\\s+files?\\b`, 'gi'), '$1').replace(new RegExp(`\\bfiles?\\s+(${FILE_TOKEN.source})`, 'gi'), '$1');
      const k = kinds(named);
      const tokens = [...base.matchAll(FILE_TOKEN)].map((t) => safeRelative(t[0])).filter(Boolean)
      const tokens2 = tokens.concat(keptFromTail(sp0.tail)); // kinds, 'strict' and else-words still read the WHOLE object (as before); only the files in an instruction part may be opened
      const residue = k.residue;
      return { hasElse, strict: BROAD.test(residue) || (!hasElse && !object.trim()), tokens: tokens2, exts: k.exts, tests: k.tests };
    });
    const strict = Boolean(code || ro || per.some((x) => x.strict));
    const explicitElse = per.some((x) => x.hasElse);
    const named = [...new Set([...per.flatMap((x) => x.tokens), ...namedProtect(text)])];
    const asked = !strict && (explicitElse || extra || nothing) ? changeTargets(text, named) : { files: [], nouns: [] };
    // "nothing else" / "only that" alone (no "don't") is a limit only when the message names something to change: "I need nothing else" is not one
    const elseHit = !strict && (explicitElse || Boolean(nothing) || (Boolean(extra) && (asked.files.length > 0 || asked.nouns.length > 0)));
    const broad = strict || elseHit;
    const protect = named; const protectNouns = protectNounsOf(text);
    const exts = [...new Set(per.flatMap((x) => x.exts))]; const tests = per.some((x) => x.tests);
    const noCommands = Boolean(nc);
    if (!m && !code && !ro && !nc && !elseHit && !(extra && POSITIVE.test(text) && !protect.length)) continue; // a bare "nothing else" with nothing named
    // "do not touch the colours": nothing a write can be checked against. It is kept, and the chip says it is not enforced (never dropped in silence)
    const unapplied = (Boolean(m) || Boolean(extra)) && !broad && !protect.length && !noCommands && !exts.length && !tests;
    const quote = clean((m ?? extra ?? code ?? ro ?? nc ?? nothing)[0], 100);
    const part = PART_RE.exec(text)?.[1]?.trim() ?? '';
    const next = { broad, allowMode: elseHit, allow: elseHit ? asked.files : [], allowNouns: elseHit ? asked.nouns : [], lifted: [], protect: protect.slice(0, 12), protectNouns, protectExt: exts, protectTests: tests, unapplied: unapplied ? [quote] : [], partial: /^(?:file|files|code|text|whole|entire)$/i.test(part) ? '' : part.slice(0, 40), outputs: nothing ? onlyAsked(namedOutputs(text), asked.files) : mergeOutputs(emptyOutputs(), namedOutputs(text)), quote, noCode: Boolean(code), noCommands };
    r = r ? tightenWith(r, next) : next; // a second limit only adds to the first
  }
  return r;
}
/** What a rule keeps on the session record has no `resolved` part (it is worked out again from the folder each reply). */
export function stripResolved(rule) { if (rule && typeof rule === 'object') delete rule.resolved; return rule; }

const isFile = (p) => /\.[a-z0-9]{1,5}$/i.test(String(p ?? ''));
/** The files (and "the log"-style nouns) the message asks to change or create. A file only named to be read ("from ...", "using ..."), or named with its own "don't", is not one. */
function changeTargets(text, protect = []) {
  // "Don't take the tests' word for it: check the code ... and write a verdict in out/verdict.md": a "don't" with no change verb owns nothing after its colon, so the write request after it still counts
  text = String(text).replace(/\b(?:don['\u2019]?t|do\s+not|never)\s+(?!(?:go\s+and\s+|try\s+to\s+|ever\s+)?(?:change|modify|edit|fix|touch|rewrite|alter|overwrite|refactor|write|update|delete|remove|create|add|run|execute|use)\b)[^:.\n]{0,60}:/gi, ' ');
  const files = []; const nouns = []; const hard = new Set(protect.map((f) => aliasFree(f).path));
  for (const clause of String(text).split(CLAUSE_SPLIT)) {
    if (!clause) continue;
    if (NEGATED.test(clause)) { // "don't touch anything else except b.md": the exception is something to change
      { const e = EXCEPT_ELSE.exec(clause); if (e) for (const t of e[1].matchAll(FILE_TOKEN)) { const f = safeRelative(t[0]); if (f && isFile(f)) files.push(f); } }
      continue;
    }
    const v = POSITIVE.exec(clause); if (!v) continue;
    let prevEnd = v.index + v[0].length; let prevRead = false;
    for (const t of clause.matchAll(FILE_TOKEN)) {
      if (t.index < v.index) continue;
      const segment = clause.slice(prevEnd, t.index);
      const read = READ_ROLE.test(segment) || (prevRead && /^\s*(?:,|and|&|or|plus|as\s+well\s+as)?\s*$/i.test(segment));
      prevEnd = t.index + t[0].length; prevRead = read;
      const f = safeRelative(t[0]);
      if (!read && f && isFile(f)) files.push(f);
    }
    for (const n of clause.matchAll(NOUN_AFTER)) {
      const before = clause.slice(0, n.index + n[0].length - n[1].length);
      if (READ_ROLE.test(before.split(/\b(?:and|,)\b/i).at(-1) ?? '')) continue;
      const noun = n[1].toLowerCase();
      if (!GENERIC_NOUN.has(noun)) nouns.push(noun);
      // "the board and the log": the nouns that follow in the same list
      let tail = clause.slice(n.index + n[0].length);
      for (let k = 0; k < 4; k++) { const more = /^\s*(?:,|and|&)\s*(?:the|my|our)\s+([a-z][a-z-]{1,20})\b(?!\.\w)/i.exec(tail); if (!more) break; const nn = more[1].toLowerCase(); if (!GENERIC_NOUN.has(nn)) nouns.push(nn); tail = tail.slice(more[0].length); }
    }
  }
  return { files: [...new Set(files)].filter((f) => !hard.has(aliasFree(f).path)).slice(0, 12), nouns: [...new Set(nouns)].slice(0, 6) };
}
export const parseWriteRule = (typed) => foldRule(null, typed);

/** `b` added to `a`: never looser. */
function tightenWith(a, b) {
  const broad = a.broad || b.broad;
  let outputs;
  if (a.broad && b.broad) outputs = { folders: a.outputs.folders.filter((f) => b.outputs.folders.some((g) => within(f, g)) || b.outputs.files.length === 0 && b.outputs.folders.length === 0), files: a.outputs.files.filter((f) => b.outputs.files.includes(f) || b.outputs.folders.some((g) => within(f, g)) || (b.outputs.files.length === 0 && b.outputs.folders.length === 0)) };
  else outputs = a.broad ? a.outputs : b.broad ? b.outputs : mergeOutputs(a.outputs, b.outputs);
  // L6: a "don't touch anything else" belongs to the message it was said in: a newer one of the same kind names its own files; a "read only" or "don't change anything" on either side leaves no file open
  const pick = a.broad && b.broad ? (a.allowMode && b.allowMode ? b : null) : a.broad ? (a.allowMode ? a : null) : b.broad ? (b.allowMode ? b : null) : null;
  return { broad, allowMode: Boolean(pick), allow: pick?.allow ?? [], allowNouns: pick?.allowNouns ?? [], lifted: [], protect: [...new Set([...a.protect, ...b.protect])].slice(0, 12), protectNouns: [...new Set([...(a.protectNouns ?? []), ...(b.protectNouns ?? [])])].slice(0, 6), protectExt: [...new Set([...(a.protectExt ?? []), ...(b.protectExt ?? [])])], protectTests: Boolean(a.protectTests || b.protectTests), unapplied: [...new Set([...(a.unapplied ?? []), ...(b.unapplied ?? [])])].slice(0, 4), partial: b.partial || a.partial || '', outputs, quote: a.quote, noCode: a.noCode || b.noCode, noCommands: a.noCommands || b.noCommands };
}
const within = (child, parent) => { const c = norm(child); const p = norm(parent); return c === p || c.startsWith(`${p}/`); };

/**
 * The model's set_limits call: only tightens, and only with words the person typed (`quote` must be in a typed message).
 * @returns {{ rule: object } | { error: string }}
 */
export function applySetLimits(rule, args, typed) {
  const quote = clean(args?.quote, 100);
  const said = (Array.isArray(typed) ? typed : []).join('\n').toLowerCase();
  if (!quote || !said.includes(quote.toLowerCase())) return { error: 'set_limits needs "quote": the words the person typed that state the limit, copied exactly. Nothing was set.' };
  const list = (v) => (Array.isArray(v) ? v : []).map((p) => safeRelative(p)).filter(Boolean).slice(0, 12);
  const next = { broad: false, allowMode: false, allow: [], allowNouns: [], lifted: [], protectNouns: [], protectExt: [], protectTests: false, unapplied: [], partial: '', protect: list(args?.read_only), outputs: emptyOutputs(), quote, noCode: args?.no_code === true, noCommands: args?.no_commands === true };
  const writeOnly = list(args?.write_only);
  if (writeOnly.length) { next.broad = true; for (const p of writeOnly) (/\.[a-z0-9]{1,5}$/i.test(p) ? next.outputs.files : next.outputs.folders).push(p); }
  if (!next.broad && !next.protect.length && !next.noCode && !next.noCommands) return { error: 'set_limits had nothing to set: give read_only, write_only, no_code or no_commands. Nothing was set.' };
  return { rule: rule ? tightenWith(rule, next) : next };
}

export const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();

/** One path segment as NTFS reads it: the ":stream" part dropped, trailing dots and spaces dropped, lower case. */
const segment = (s) => String(s).replace(/:.*$/, '').replace(/[. ]+$/, '').toLowerCase();
const SHORT = /~\d/;
/** The path with every segment normalised; `short` is true when a segment looks like an 8.3 short name. */
export function aliasFree(rel) {
  const segs = String(rel ?? '').replace(/\\/g, '/').split('/').filter((s) => s && s !== '.').map(segment);
  return { path: segs.join('/'), short: segs.some((s) => SHORT.test(s)), segs };
}

/**
 * The message that refuses a write, or null when the rule allows it.
 * @param rule the rule
 * @param canonRel what workspace.canon(path) returned: the real path relative to the folder, null when it leaves the folder, false when it cannot be worked out
 * @param spelled the path as the model wrote it (for the same alias checks: a short name in the spelling is refused even when canon resolved it)
 */
export function writeRefusal(rule, canonRel, spelled = '') {
  if (!rule) return null;
  const said = `ERROR: the person said "${rule.quote}" (rule from their message, kept for this chat); that file is protected.`;
  const hint = `Next step: do not look for another way around it. ${rule.broad ? 'Say what you could not do in your reply, or ask the person to lift the limit.' : 'Leave that file as it is, or ask the person to lift the limit.'}`;
  if (canonRel === null || canonRel === false) return `${said} Where this path really lands cannot be worked out (it leaves the folder or goes through a link), so it was not written. ${hint}`;
  const real = aliasFree(canonRel); const asked = aliasFree(spelled);
  if (real.short || asked.short) return `${said} A short (8.3) file name such as PACKAG~1.JSO is refused while a limit is on, because it can name any file. Use the full name. ${hint}`;
  const p = real.path;
  if (p === '.bunny' || p.startsWith('.bunny/')) return null; // Bunny's own plan and notes (checked on the real path, so a junctioned .bunny is not this)
  const ext = (real.segs.at(-1) ?? '').split('.').slice(1).pop() ?? '';
  const listed = (list, q) => list.some((f) => { const n = aliasFree(f).path; return q === n || q.startsWith(`${n}/`); });
  if (protectedByName(rule, p, ext)) return `${said} ${hint}`; // a file the person protected by name, or a kind of file, is never opened by a card: only their own typed words lift it
  const lifted = (rule.lifted ?? []).some((f) => aliasFree(f).path === p); // the person clicked Allow on Bunny's own card about this file
  if (rule.broad && !lifted) {
    const ok = rule.outputs.folders.some((f) => listed([f], p)) || rule.outputs.files.some((f) => aliasFree(f).path === p) || allowFiles(rule).some((f) => aliasFree(f).path === p);
    if (!ok) return `${said} Files may only be written in: ${allowedList(rule) || 'nowhere (no place to save was named)'}. Everything else in this folder is protected.${rule.allowMode ? ' Do not ask your own question about it: an answer to your question opens nothing.' : ''}${unclearText(rule)} ${hint}`;
  }
  if (rule.noCode && CODE_EXT.has(ext)) return `${said} The person said no code, so a .${ext} file is not written. ${hint}`;
  return null;
}
/** A file the person protected by name, or a whole kind of file ("the html", "the tests"): never offered on a card, never opened by one. */
/** "the board" fits a file by its WHOLE base name (board.md, boards.txt) with a document/text extension, at any depth, whether or not the file exists yet. */
const TEXT_EXT = new Set(['md', 'markdown', 'txt', 'text', 'csv', 'tsv', 'log', 'rst', 'adoc', 'json', 'rtf']);
export function nounFits(noun, p) { const base = String(p).split('/').pop().toLowerCase(); const dot = base.lastIndexOf('.'); return dot > 0 && TEXT_EXT.has(base.slice(dot + 1)) && new Set([noun, noun.replace(/s$/, ''), `${noun}s`]).has(base.slice(0, dot)); }
export function protectedByName(rule, p, ext = '') {
  const listedIn = (list) => list.some((f) => { const n = aliasFree(f).path; return p === n || p.startsWith(`${n}/`); });
  return Boolean((rule.protect?.length && listedIn(rule.protect)) || (rule.protectNouns ?? []).some((n) => nounFits(n, p)) || (rule.resolved?.protectFiles?.length && listedIn(rule.resolved.protectFiles)) || ((rule.protectExt ?? []).length && (rule.protectExt ?? []).includes(ext || ((p.split('/').pop() ?? '').split('.').slice(1).pop() ?? ''))) || (rule.protectTests && isTestPath(p)));
}
const allowFiles = (rule) => [...(rule.allow ?? []), ...(rule.resolved?.files ?? [])];
const allowedList = (rule) => [...new Set([...rule.outputs.folders.map((f) => `${f}/`), ...rule.outputs.files, ...allowFiles(rule).filter((f) => !(rule.resolved?.hide ?? []).includes(String(f).toLowerCase())), ...(rule.lifted ?? [])])].join(', '); // names the person's read rules hide are enforced but not shown
/** "the log" that no single file fits: the model is told to ask, and what its answer can do. */
const unclearText = (rule) => (rule.resolved?.unclear ?? []).map((u) => ` The person's words "the ${u.noun}" fit ${u.count === 0 ? 'no file here' : `${u.count} files (${(u.files ?? []).join(', ')})`}, so which file is meant is not clear: do not guess. Write to the one you mean and Bunny will ask the person by itself, or tell them in your reply which file you mean.`).join('');

// ---- commands -------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Every place a command text writes to, as far as the text shows. `unknown` is true for a form that changes files without saying which. */
export function commandWrites(command) {
  const text = String(command ?? '');
  const targets = []; let unknown = false;
  const add = (t) => { const c = String(t ?? '').trim().replace(/^["'`]|["'`;,)]+$/g, ''); if (c && !/^\$null$|^nul$|^&\d$|^\/dev\/null$/i.test(c)) targets.push(c); };
  for (const m of text.matchAll(/(?:^|[^<>\w-])(?:\d?>>?|>\|?)\s*("[^"]+"|'[^']+'|[^\s;|&)]+)/g)) add(m[1]);
  for (const m of text.matchAll(/(?<![\w./\\-])(?:Set-Content|Add-Content|Out-File|Export-Csv|Export-Clixml|Tee-Object|New-Item|Remove-Item|Rename-Item|Clear-Content|Set-ItemProperty|Move-Item|Copy-Item|tee|touch|mkdir|md|ni|del|erase|rm|rmdir|rd|mv|move|cp|copy|ren)(?![\w.-])((?:\s+(?:-\w+(?:\s+(?!-)[^\s;|&]+)?|"[^"]+"|'[^']+'|[^\s;|&-][^\s;|&]*))*)/gi)) {
    const verb = m[0].split(/\s/)[0].toLowerCase();
    const args = m[1].replace(/-(?:Value|InputObject|Encoding|Stream|ItemType|Filter|Include|Exclude)\b(?:\s+(?:"[^"]*"|'[^']*'|[^\s;|&-][^\s;|&]*))?/gi, '');
    const parts = [...args.matchAll(/-(?:Path|FilePath|LiteralPath|Destination)\s+("[^"]+"|'[^']+'|[^\s;|&]+)|(?:^|\s)("[^"]+"|'[^']+'|[^\s;|&-][^\s;|&]*)/gi)];
    let any = false;
    for (const p of parts) { const t = p[1] ?? p[2]; if (!t) continue; add(t); any = true; }
    if (!any) unknown = true;
  }
  if (/\bsed\s+(?:-[a-z]*i|--in-place)\b|\bperl\s+-[a-z]*i\b|\bgit\s+(?:checkout\s+--|(?:restore|apply|reset\s+--hard|clean|stash|merge|rebase|pull|cherry-pick|revert|am|mv|rm)\b)|\bnpm\s+(?:install|i|ci|uninstall|update|pkg)\b|\byarn\s+(?:add|install|remove)\b|\bpnpm\s+(?:add|install|remove)\b|\bpip\d?\s+install\b|\b(?:eslint|prettier|black|gofmt|rustfmt)\b[^\n;|]*\s(?:--fix|--write|-w)\b|\bcomposer\s+(?:install|update|require)\b|\bmklink\b|(?:^|[;&|]\s*)ln\s|-ItemType\s+(?:HardLink|SymbolicLink|Junction)\b|\b(?:\[?System\.IO\.File\]?::(?:Write|Append|Delete|Move|Copy|Create)|Set-ItemProperty)\b/i.test(text)) unknown = true;
  if (/\b(?:python\d?|node|ruby|perl|php|powershell|pwsh|bash|sh|cmd)\b[^\n]*\s(?:-c|-e|-command|\/c)\b/i.test(text)) unknown = true; // a program given as text: what it writes is not in the command
  const link = /\bmklink\b|(?:^|[;&|]\s*)ln\s|-ItemType\s+(?:HardLink|SymbolicLink|Junction)\b/i.test(text);
  return { targets: [...new Set(targets)].slice(0, 20), unknown, link };
}

/** The refusal for a command under a limit, or null. `canonOf` resolves a target path to what workspace.canon would return (async). */
export async function commandRefusal(rule, command, canonOf) {
  if (!rule) return null;
  const said = `ERROR: the person said "${rule.quote}" (rule from their message, kept for this chat).`;
  if (rule.noCommands) return `${said} The person said no commands, so nothing was run. Next step: tell the person what you would have run, or ask them to lift the limit.`;
  const w = commandWrites(command);
  // a link makes a second name for a file: writing the new name would change the protected one, so no link under any file limit
  if (w.link && (rule.broad || rule.noCode || rule.protect.length || (rule.protectExt ?? []).length || rule.protectTests || rule.resolved?.protectFiles?.length)) return `${said} A link command was not run: a link makes a second name for a file, and writing to it would change the protected file. Next step: do not make links; ask the person to lift the limit if one is needed.`;
  for (const t of w.targets) {
    const refused = writeRefusal(rule, await canonOf(t), t);
    if (refused) return `${refused.replace(/^ERROR: /, 'ERROR: this command writes ' + t + ': ')}`;
  }
  if (w.unknown && (rule.broad || rule.noCode)) return `${said} This command changes files in a way its text does not show (a program, a formatter, a package or git change), so it was not run while the limit is on. Next step: do the part that only reads, write your findings to ${allowedList(rule) || 'the reply'}, or ask the person to lift the limit.`;
  return null;
}

/** The text of the chip the person sees: what is covered and what is not. */
export function ruleChip(rule) {
  if (!rule) return '';
  const where = allowedList(rule);
  const unclear = (rule.resolved?.unclear ?? []).map((u) => `"the ${u.noun}" fits ${u.count === 0 ? 'no file' : `${u.count} files`}: Bunny will ask which`).join('; ');
  const bits = [...rule.protect, ...(rule.resolved?.protectFiles ?? []), ...(rule.protectNouns ?? []).map((n) => `any file named "${n}"`), ...((rule.protectExt ?? []).length ? [`${[...new Set(rule.protectExt)].map((e) => `.${e}`).join(' ')} files`] : []), ...(rule.protectTests ? ['test files'] : [])];
  let what;
  if (rule.broad && rule.allowMode) what = `Bunny edits only ${where || 'the files you named'}${unclear ? ` (${unclear})` : ''}; every other file is protected`;
  else if (rule.broad) what = `Bunny writes files only in ${where || 'nowhere'}`;
  else if (bits.length) what = `Bunny will not write ${bits.join(', ')}`;
  else if (rule.unapplied?.length) what = 'Bunny cannot check this one file by file (it names no file or kind of file), so it keeps it in mind and changes only what the request needs, but cannot enforce it';
  else what = 'Bunny runs no commands';
  const extra = `${rule.noCode ? '; no code files' : ''}${rule.noCommands && (rule.broad || bits.length) ? '; no commands' : ''}`;
  const partial = rule.partial ? ` Bunny limits the whole file: it cannot check which part of it ("${rule.partial}") changes.` : '';
  return `Limit from your message ("${rule.quote}"): ${what}${extra} in this chat.${partial} Covered: Bunny's file tools and commands whose text shows a file being written. Not covered: what a program it runs does inside. Say "you can edit anything now" to lift this.`;
}

/** Text that came from the model or the person, shown as code so a crafted name cannot become a link or formatting inside a line that reads as Bunny's own words. */
export const asCode = (t, max = 120) => `\`${String(t ?? '').replace(/[^\x20-\x7e]/g, '?').replace(/`/g, "'").slice(0, max)}\``;
/** Bunny's own closing line when a limit left files alone (written by code, not by the model). */
export function leftAloneNote(quote, left, hardLeft) {
  const names = (list) => { // a name with a look-alike, control or other non-ASCII character is never printed: it is counted
    const plain = list.filter((f) => /^[\x20-\x7e]+$/.test(f)); const odd = list.length - plain.length;
    return [...plain.map((f) => asCode(f)), ...(odd ? [`${odd} ${odd > 1 ? 'files' : 'file'} with an unusual name`] : [])].join(', ');
  };
  const said = [];
  if (left.length) said.push(`Bunny did not change ${names(left)}. Say "you can edit anything now" to lift the limit, or ask for one of them by name and Bunny will ask you.`);
  if (hardLeft.length) said.push(`Bunny did not change ${names(hardLeft)} and will not offer to: ${left.length ? 'those are' : 'they are'} protected by name, or hold secrets, or have a name Bunny cannot show safely. Only "you can edit anything now" opens ${hardLeft.length > 1 ? 'them' : 'it'}.`);
  return said.length ? `Because of your limit (${asCode(quote ?? "don't touch anything else", 100)}), ${said.join(' ')}` : '';
}
