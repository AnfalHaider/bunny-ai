/**
 * v0.1.22 (the owner's go, 2026-12-24: "Yes, include it"; Security's rules in docs/security/2026-12-24-delete-limit-spec.md): "don't delete / remove / rename / move X" is a hard limit.
 * It is a SEPARATE field of the rule (`keepRule`), never `protect`, and no limit that exists today changes. The keep itself limits no write. BUT today's write fold (writeLimit.js DONT_VERB) already reads "don't delete/remove X" as a don't-change when the same message holds a "don't change" clause, so in such a message X is also write-protected, as in 0.1.21 (release notes say so).
 *   - set only by the person's own typed words (foldKeep reads what limitFor hands it: origin 'person'), lifted only by their typed words, per file; no card, no model call can lift or set it;
 *   - checked on commands only (Bunny has no delete or move tool): a delete, rename or move verb on the file, on a folder that holds it, or on a wildcard that can match it, a move onto it, a link over it,
 *     a delete or move API in a program given as text, and a delete or move form whose target cannot be worked out (fail closed);
 *   - NOT covered, and the chip says so: a program or script Bunny runs that deletes inside it, computer use, tools made with create_tool, MCP connectors, emptying a file (that is an edit).
 * Not built, by the Chief's cut: a broad keep ("don't delete anything", "everything", "the project"). "anything in src" is kept.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import { safeRelative } from './namedOutputs.js';
import { aliasFree, ruleChip } from './writeLimit.js';

const APOS = "['\\u2019\\u02bc`]";
const NEG = `(?:do\\s*not|don${APOS}?\\s?t|never|must\\s*not|mustn${APOS}?t)`;
const VERB = '(?:delete|remove|rename|move)';
const LEAD = '(?:(?:touch|change|edit|modify|alter|overwrite)\\s*(?:,|\\bor\\b|\\band\\b)\\s*)?'; // "don't touch or delete X"
const VERBS = `${LEAD}${VERB}(?:\\s*(?:,|/|\\bor\\b|\\band\\b|&)\\s*(?:(?:or|and)\\s+)?${VERB}){0,3}(?:\\s*(?:,|\\bor\\b|\\band\\b)\\s*(?:touch|change|edit|modify|alter|overwrite)\\b)*`;
const DONT = new RegExp(`\\b${NEG}\\s+(?:think\\s+(?:you\\s+)?(?:should|can|ought\\s+to)\\s+)?(?:(?:ever|please|go\\s+and|try\\s+to|just)\\s+)*(${VERBS})\\s+((?:(?![ \\t]{0,40}[,;]?[ \\t]{0,40}(?:(?:and|but|or)[ \\t]{1,40})?${NEG}(?![a-z]))(?:[^\\n.!?;]|[.!?](?=\\S))){1,240})`, 'gi'); // the object ends before the next "don't ...": two don'ts in one sentence are two clauses
const CONTENT = new Set(['line', 'lines', 'text', 'word', 'words', 'paragraph', 'paragraphs', 'section', 'sections', 'entry', 'entries', 'item', 'items', 'row', 'rows', 'column', 'columns', 'comment', 'comments', 'function', 'functions', 'method', 'methods', 'class', 'classes', 'variable', 'variables', 'import', 'imports', 'parameter', 'parameters', 'argument', 'arguments', 'test', 'duplicate', 'duplicates', 'whitespace', 'character', 'characters', 'header', 'headers', 'heading', 'headings', 'field', 'fields', 'key', 'keys', 'value', 'values', 'style', 'styles', 'on', 'back', 'forward', 'out', 'up', 'down']);
const FS_PLACE = /^(?:(?:the|this|my|our|that)\s+)*(?:work\s*folder|folder|directory|dir|repo|repository|project|disk|drive|computer|pc|workspace|here|git|version\s+control)\b/i;
const DET = /^(?:(?:the|my|our|this|that|these|those|a|an|old|file|files|folder|directory)\s+)+/i;
const TAIL_NOUN = /\s+(?:file|files|folder|directory|dir)$/i;
const CUT = /\s+(?:but|except|instead|because|then|so|since|unless|until|while|when|apart|besides)\b|,\s*(?:but|then|so)\b/i;
const ANY_IN = /^(?:the\s+)?(?:anything|everything|any\s+files?|all\s+(?:of\s+)?(?:the\s+)?files?)\s+(?:in|inside|under|within)\s+(?:the\s+)?(.{1,120})$/i;
const BROAD_WORD = /^(?:the\s+)?(?:anything|everything|any\s+files?|all\s+(?:of\s+)?(?:the\s+)?files?|this\s+folder|the\s+(?:whole\s+|entire\s+)?(?:project|repo|repository|folder|directory|workspace|codebase|app))(?![\w-]|\.\w)/i; // not "the app.js" or "the project.json": those name a file
const MAX_ENTRIES = 12;
const TOUCH = /\b(?:touch|change|edit|modify|alter|overwrite)\b/i;

/** A file-looking token: an extension, a dot file, a path separator. */
const fileish = (t) => /[\\/]/.test(t) || /\.[a-z0-9]{1,8}$/i.test(t) || /^\.[\w.-]+$/.test(t);
const unquote = (s) => { const m = /^["'\u201c\u2018`](.+?)["'\u201d\u2019`]$/.exec(s.trim()); return m ? { name: m[1], quoted: true } : { name: s.trim(), quoted: false }; };

/** The entries ({ path, name, under }) the object of one "don't <verb>" makes. `has(name)` says whether a top-level file or folder of that name exists. */
function entriesOf(objRaw, has) {
  let obj = String(objRaw ?? '').split(/[\n;]|\.(?!\w)/)[0];
  obj = obj.split(CUT)[0].trim().replace(/[?!,]+$/, '').trim().replace(/\s+(?:now|please|too|anyway|again|ever|anymore|at\s+all|though|ok|okay)$/i, '').trim();
  if (!obj) return [];
  const any = ANY_IN.exec(obj);
  if (any) { // "anything in src": every file under that folder
    const folder = unquote(any[1].replace(DET, '').replace(TAIL_NOUN, '')).name.replace(/[\\]/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    const rel = folder && (fileish(folder) || has(folder) || /\bfolder|directory\b/i.test(any[1])) ? safeRelative(folder) : null;
    return rel ? [{ path: rel.toLowerCase(), under: true }] : [];
  }
  if (BROAD_WORD.test(obj)) return []; // a broad keep is not built (the Chief's cut): nothing is set
  let head = obj; let container = null;
  const c = /\s+(?:from|out\s+of|in|inside|of)\s+(.+)$/i.exec(obj);
  if (c) { head = obj.slice(0, c.index); container = c[1].trim(); }
  if (container !== null && !FS_PLACE.test(container)) return []; // "remove foo.js from the imports", "from package.json": it is about contents
  const first = head.replace(DET, '').split(/\s+/).slice(0, 3).map((w) => w.toLowerCase().replace(/[^a-z]/g, ''));
  if (first.some((w) => CONTENT.has(w))) return []; // the object is a kind of content, not a file
  const out = [];
  for (const piece0 of head.split(/\s*(?:,|&|\band\b|\bor\b)\s*/i)) {
    const piece = piece0.trim().replace(DET, '');
    if (!piece) continue;
    const folderWord = TAIL_NOUN.test(piece) || /^(?:folder|directory)\s+/i.test(piece0.replace(DET, ''));
    const bare = piece.replace(TAIL_NOUN, '').replace(/^(?:folder|directory)\s+/i, '');
    const { name, quoted } = unquote(bare);
    const text = name.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!text || (!quoted && /\s/.test(text))) break; // an ordinary sentence follows: the names end here
    const trailing = /\/$/.test(text); const clean = text.replace(/\/+$/, '');
    const looks = quoted || fileish(clean) || trailing || folderWord || has(clean);
    if (!looks) break;
    const rel = safeRelative(clean);
    if (!rel) break;
    out.push({ path: rel.toLowerCase(), name: !rel.includes('/'), ...(folderWord || trailing ? { folder: true } : {}) });
  }
  return out;
}

const LIFT_ANY = /\b(?:you\s+(?:can|may)|go\s+ahead\s+and|it'?s\s+(?:ok|okay|fine)\s+to|you\s+are\s+allowed\s+to)\s+(?:now\s+)?(?:go\s+ahead\s+and\s+)?(?:delete|remove|rename|move)\b([^\n]{0,200})/gi;
const LIFT_RULE = /\blift\s+(?:the|that)\s+(?:delete|remove|rename|move|keep)\w*\s+(?:limit|rule|restriction)\b/i;
const ORDER = /(?:^|[.!?;\n])\s*(?:(?:please|now|ok|okay|then),?\s+)*(?:delete|remove)\s+([^\n]{1,200})/gi;

/**
 * The keep rule after these typed messages: `prev` plus what they set, minus what they lift. Only what the person typed reaches here.
 * @returns {null | { entries: object[], quote: string }}
 */
export function foldKeep(prev, typed, has = () => false) {
  let rule = prev && Array.isArray(prev.entries) ? { entries: prev.entries.map((e) => ({ ...e })), quote: String(prev.quote ?? '') } : null;
  for (const raw of Array.isArray(typed) ? typed : []) {
    const text = String(raw ?? '').slice(0, 20000);
    // lifts first: "you can delete X now" names its file and lifts that file only; with no file named it lifts every kept file; "lift the delete rule" the same
    if (rule) {
      let lifted = false;
      const drop = (list) => { rule.entries = rule.entries.filter((e) => !list.some((l) => l.path === e.path || (e.name && e.path === l.path.split('/').pop()) || (l.name && l.path === e.path.split('/').pop()))); lifted = true; };
      if (LIFT_RULE.test(text)) { rule = null; continue; }
      for (const m of text.matchAll(LIFT_ANY)) {
        const rest = m[1].replace(/^\s*now\b/i, '').trim();
        const list = entriesOf(rest, has);
        if (list.length) drop(list);
        else if (!rest || /^(?:the\s+)?(?:things|anything|everything|any\s+files?|all(?:\s+files?)?|stuff)\b/i.test(rest)) { rule = null; break; }
        else if (/^(?:it|them|that|this)\b(?!\s*[,;]|\s+(?:later|after|once|when|if|but|not|first|tomorrow|soon|again|next|before|until|unless))/i.test(rest) && rule.entries.length === 1) { rule = null; break; } // "it" lifts a single kept file; with several kept, the person names which
      }
      for (const m of text.matchAll(ORDER)) { const list = entriesOf(m[1], has); if (list.length) drop(list); }
      if (lifted && !rule.entries.length) { rule = null; continue; }
    }
    let n = 0;
    for (const m of text.matchAll(DONT)) {
      if (++n > 40) break;
      const list = entriesOf(m[2], has);
      if (!list.length) continue;
      const quote = `${m[0].slice(0, 100)}`.replace(/\s+/g, ' ').trim();
      const merged = [...(rule?.entries ?? [])]; for (const e of list) if (!merged.some((x) => x.path === e.path && Boolean(x.under) === Boolean(e.under))) merged.push(e);
      rule = { entries: merged.slice(0, MAX_ENTRIES), quote: rule?.quote && rule.entries.length ? rule.quote : quote };
    }
  }
  return rule && rule.entries.length ? rule : null;
}

/** True when a message asks for a keep this limit does not build ("don't delete anything / everything / the project"): the person is told so, once. */
export function asksBroadKeep(text) {
  let n = 0;
  for (const m of String(text ?? '').slice(0, 20000).matchAll(DONT)) { if (++n > 40) break; if (BROAD_WORD.test(String(m[2] ?? '').trim()) && !entriesOf(m[2], () => false).length) return true; }
  return false;
}
export const BROAD_NOTE = 'Not set: I can only protect files or folders you name. Say which ones, for example "don\'t delete notes.md".';

/** The text for the write fold: today's text unchanged (no write limit gets looser), except a clause that also says touch, change or edit ("don't delete or touch X", "don't touch or delete X"): that is also a write limit and is handed over as "Don't touch X". */
export function withoutKeepClauses(text, has = () => false) {
  return String(text ?? '').replace(DONT, (whole, _verbs, obj) => (entriesOf(obj, has).length && TOUCH.test(whole) ? `Don't touch ${obj}.` : whole)); // "delete or touch X" is also a write limit: only its touch half is left for the write fold
}

// ---- commands -------------------------------------------------------------------------------------------------------------------------------------------------------------

const DEL_VERB = '(?:rm|rmdir|rd|del|erase|remove-item|ri|unlink|shred|rimraf|git\\s+rm)';
const MOVE_VERB = '(?:mv|move|ren|rename|rename-item|rni|move-item|mi|git\\s+mv)';
const VERB_RE = new RegExp(`(?<![\\w./\\\\-])(${DEL_VERB}|${MOVE_VERB})(?![\\w.-])`, 'gi');
const API = /\b(?:os\.(?:remove|unlink|rename|replace|rmdir|removedirs)|shutil\.(?:rmtree|move)|fs['")\]]*(?:\.promises)?\.(?:rm|rmSync|unlink|unlinkSync|rename|renameSync|rmdir|rmdirSync)|File\.(?:Delete|Move)|Directory\.(?:Delete|Move)|\[IO\.(?:File|Directory)\]::(?:Delete|Move)|Path\([^)]*\)\.(?:unlink|rename)|fs-extra|rimraf)\b/i;
const WIPES = /\bgit\s+(?:clean|reset\s+--hard|checkout\s+(?:--\s+)?\.|stash\s+(?:-\w*[ua]\w*|--include-untracked|--all))\b|\brobocopy\b[^\n;|&]*\s\/(?:mir|purge)\b|\b(?:npx\s+)?rimraf\b|\bmake\s+clean\b|\b(?:npm|yarn|pnpm)\s+(?:run\s+)?clean\b/i;
const API2 = /\[(?:System\.)?IO\.(?:File|Directory)\]\s*::\s*(?:Delete|Move|Replace)|\)\s*\.\s*(?:Delete|MoveTo|Remove)\s*\(|\.\s*(?:Delete|MoveTo)\s*\(|\b(?:rmSync|unlinkSync|renameSync|rmdirSync|rmtree|removedirs)\s*\(|\.(?:unlink|rename)\s*\(|pathlib[\s\S]*\.replace\s*\(/i;
const FIND_DEL = /\bfind\b[^\n;|&]*\s-(?:delete\b|(?:exec(?:dir)?|ok(?:dir)?)\s+(?:rm|del|erase|mv|move|ren|rename|unlink|rmdir|rd|shred|remove-item|ri|git\s+(?:rm|mv))\b)/i;
const MOVERS = /\brobocopy\b[^\n;|&]*\s\/mov(?:e)?\b|\bzip\b[^\n;|&]*\s-\w*m\w*\b|\b7z[a]?\b[^\n;|&]*\s-sdel\b|\btar\b[^\n;|&]*--remove-files\b|\brsync\b[^\n;|&]*--remove-source-files\b/i;
const LINK = /\bmklink\b|(?:^|[;&|]\s*)ln\s|-ItemType\s+(?:HardLink|SymbolicLink|Junction)\b/i;
const EVASIVE = /\beval\b|\w\^\w|\w""\w|["']\s*\+\s*["']/i;
const HIDING = /\s-enc(?:odedcommand)?\b|\biex\b|invoke-expression|\bcmd\s+\/v\b|\$\{IFS\}/i; // code the text cannot show: refused whenever a keep is on
const CD = /\b(?:cd|chdir|pushd|set-location|sl)\b\s/i;
const NAMED_VALUE = /^-(?:path|literalpath|destination|newname|filepath)$/i;

/** Split the words after a verb (up to the next separator outside quotes) into tokens. */
function wordsAfter(text, from) {
  const words = []; let cur = ''; let quote = '';
  for (let i = from; i < text.length && words.length < 400; i += 1) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = ''; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/[;|&\n\r]/.test(ch)) break;
    if (/\s/.test(ch)) { if (cur) { words.push(cur); cur = ''; } continue; }
    cur += ch;
    if (cur.length > 400) break;
  }
  if (cur) words.push(cur);
  return words.map((w) => w.replace(/^["'`]+|["'`,;)]+$/g, '')).filter(Boolean);
}

/**
 * What a command text deletes or moves, as far as the text shows. `unknown`: a delete or move form whose target cannot be worked out. `names`: every verb word seen.
 * @returns {{ deletes: string[], moves: { from: string, to: string|null }[], unknown: boolean, verbs: number }}
 */
export function commandKeeps(command) {
  const text = String(command ?? '').replace(/Microsoft\.PowerShell\.Management\\/gi, '');
  const out = { deletes: [], moves: [], unknown: false, verbs: 0 };
  let seen = 0;
  for (const m of text.matchAll(VERB_RE)) {
    if (++seen > 80) { out.unknown = true; break; }
    const verb = m[1].toLowerCase().replace(/\s+/g, ' ');
    const words = wordsAfter(text, m.index + m[0].length);
    if (verb === 'git rm' && words.some((w) => /^--(?:cached|staged)$/i.test(w))) continue; // stops tracking, deletes nothing on disk (Security's recommendation)
    out.verbs += 1;
    const isMove = new RegExp(`^${MOVE_VERB}$`, 'i').test(verb);
    const args = []; const named = {};
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      if (NAMED_VALUE.test(w)) { const v = words[i + 1]; if (v !== undefined) { named[w.slice(1).toLowerCase()] = v; i += 1; } continue; }
      if (/^-/.test(w) || /^\/[a-z?]{1,2}$/i.test(w) || /^--$/.test(w)) continue; // flags: -rf, -Force, /s /q
      args.push(w);
    }
    const sources = [...(named.path ? [named.path] : []), ...(named.literalpath ? [named.literalpath] : []), ...(named.filepath ? [named.filepath] : [])];
    if (isMove) {
      const rename = /^(?:ren|rename|rename-item|rni)$/i.test(verb);
      let to = named.destination ?? named.newname ?? null; let from = [...sources];
      if (!sources.length) { if (args.length >= 2) { to = to ?? args.at(-1); from = args.slice(0, -1); } else from = args; }
      else if (!to && args.length) to = args[0];
      if (!from.length && /-|git/.test(verb)) out.unknown = true; // "Get-ChildItem | Move-Item": nothing says what goes (a plain word like "move" with no words after it is just a word)
      for (const f of from) out.moves.push({ from: f, to: to === null ? null : (rename && !/[\\/]/.test(to) ? `${f.replace(/\\/g, '/').split('/').slice(0, -1).concat(to).join('/')}` : to) });
    } else {
      const list = [...sources, ...args];
      if (!list.length) out.unknown = true; // "Get-ChildItem | Remove-Item": nothing says what goes
      out.deletes.push(...list);
    }
  }
  for (const t of [...out.deletes, ...out.moves.flatMap((x) => [x.from, x.to ?? ''])]) if (/[$%(`{]/.test(t)) out.unknown = true; // a variable or a computed name in a verb's place
  return out;
}

const segs = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '').split('/').filter((s) => s && s !== '.');
const relNorm = (p) => segs(p).join('/').toLowerCase();
const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`, 'i');

/** The concrete kept paths: the entries made of a bare name are looked up in `known` (the files of the folder) as well. */
function concrete(rule, known) {
  const out = [];
  for (const e of rule.entries) {
    if (!e.name) { out.push({ path: e.path, under: Boolean(e.under) }); continue; }
    out.push({ path: e.path, under: Boolean(e.under) }); // the top-level one, which may not exist yet
    for (const f of known) {
      const s = segs(f.toLowerCase());
      for (let i = 0; i < s.length; i += 1) {
        if (s[i] !== e.path) continue;
        if (i === s.length - 1 || e.folder || !/\.[a-z0-9]{1,8}$/i.test(e.path)) out.push({ path: s.slice(0, i + 1).join('/'), under: Boolean(e.under) });
      }
    }
  }
  return out;
}
/** Does deleting or moving `t` (a real relative path, '.' for the folder itself) lose a kept path? */
function hits(t, kept, names) {
  const p = t === '.' ? '' : relNorm(t);
  const base = p.split('/').at(-1) ?? '';
  if (names.has(base)) return true;
  return kept.some((k) => p === '' || k.path === p || k.path.startsWith(`${p}/`) || (k.under && p.startsWith(`${k.path}/`)));
}
const quoteText = (rule) => `ERROR: the person said "${rule.quote}" (rule from their message, kept for this chat).`;

/**
 * The refusal for a command under a keep limit, or null. No card is ever offered for it.
 * @param rule the rule (rule.keepRule)
 * @param canonOf resolves a path (relative to the work folder) to what workspace.canon returns: a real relative path, null when it leaves the folder, false when it cannot be worked out
 * @param known the files of the work folder (relative), for entries made of a bare name
 */
export async function keepRefusal(rule, command, canonOf, { cwd = '', root = '', known = [] } = {}) {
  const keep = rule?.keepRule;
  if (!keep?.entries?.length) return null;
  const text = String(command ?? '');
  const said = quoteText(keep);
  const kept = concrete(keep, known);
  const names = new Set(keep.entries.filter((e) => e.name).map((e) => e.path));
  const refuse = (what) => `${said} ${what} Next step: leave it where it is, or ask the person to lift the limit by saying so in their own words (for example "you can delete it now"). Do not look for another way.`;
  const lower = text.toLowerCase();
  const mentionsKeep = keep.entries.some((e) => lower.includes(e.path.split('/').at(-1)));
  const w = commandKeeps(text);
  if (WIPES.test(text)) return refuse('This command removes files in a way its text does not show (a clean, a hard reset, a wipe), so it was not run.');
  if (LINK.test(text)) return refuse('A link command was not run: a link can hide a kept file.');
  if (API.test(text) || API2.test(text)) return refuse('This program text deletes or moves files and may touch a kept one, so it was not run.');
  if (FIND_DEL.test(text) || MOVERS.test(text)) return refuse('This command deletes or moves what it finds or packs (find -delete, a move or remove-source option), so it was not run.');
  if (HIDING.test(text)) return refuse('This command hides what it runs (encoded or built at run time), so it was not run.');
  if (EVASIVE.test(text) && (w.verbs > 0 || mentionsKeep)) return refuse('This command hides what it deletes or moves, so it was not run.');
  if (w.unknown) return refuse('This command deletes or moves something its text does not name, so it was not run.');
  const here = (t) => (/^([a-z]:|[\\/])/i.test(t) || !cwd ? t : `${cwd}/${t}`);
  const check = async (t, label) => {
    if (/[*?]/.test(t)) { // a wildcard that can match a kept path, or a folder holding one
      const re = globRe(relNorm(here(t)));
      const pat = relNorm(here(t));
      return kept.some((k) => { const s = k.path.split('/'); return s.some((_, i) => re.test(s.slice(0, i + 1).join('/'))) || (k.under && (pat === k.path || pat.startsWith(`${k.path}/`))); })
        ? refuse(`This command ${label} ${t}, a pattern that matches a kept file or a folder holding one, so it was not run.`) : null;
    }
    const real = await canonOf(t);
    if (real === false) return refuse(`Where ${t} really is cannot be worked out, so what ${label} it could not be checked and it was not run.`);
    if (real === null && CD.test(text) && /^(?:\.\.?[\\/])+/.test(t)) return check(t.replace(/^(?:\.\.?[\\/])+/, ''), label); // the command moves to another folder first ("cd src && rm ../x"): a path that climbs out is read from the top, so a kept name cannot hide behind it
    if (real === null) { // outside the folder: refused only when it holds the work folder (a parent)
      if (root) { const abs = resolve(root, here(t)); const r = relative(abs, resolve(root)); if (r === '' || (!r.startsWith('..') && !isAbsolute(r))) return refuse(`This command ${label} ${t}, a folder that holds the work folder, so it was not run.`); }
      return null;
    }
    const a = aliasFree(real); const b = aliasFree(t);
    if (a.short || b.short) return refuse('A short (8.3) file name such as CONFIG~1.JSO is refused while a keep limit is on, because it can name any file. Use the full name.');
    return hits(a.path === '' ? '.' : a.path, kept, names) ? refuse(`This command ${label} ${t}, which is kept.`) : null;
  };
  for (const t of w.deletes) { const r = await check(t, 'deletes'); if (r) return r; }
  for (const mv of w.moves) {
    const r = await check(mv.from, 'moves or renames'); if (r) return r;
    if (mv.to) { // onto a kept file: the move replaces it
      const real = /[*?]/.test(mv.to) ? null : await canonOf(mv.to);
      if (typeof real === 'string' && kept.some((k) => !k.under && aliasFree(real).path === k.path && !/\/$/.test(String(mv.to)))) return refuse(`This command moves a file onto ${mv.to}, which is kept: it would replace it.`);
    }
  }
  return null;
}

/** Does the keep limit (delete / remove / rename / move) cover this file? `rel` is relative to the folder. Reads the rule's parsed entries only, never the person's words. */
export function keepsPath(rule, rel) {
  const k = rule?.keepRule; if (!k?.entries?.length) return false;
  const p = String(rel ?? '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase(); const base = p.split('/').at(-1);
  return k.entries.some((e) => { const ep = String(e.path ?? '').toLowerCase(); return p === ep || p.startsWith(`${ep}/`) || (e.name && base === ep.split('/').at(-1)); });
}

/** The chip's part for the keep limit. */
export function keepChip(rule) {
  const k = rule?.keepRule;
  if (!k?.entries?.length) return '';
  const names = k.entries.map((e) => `${e.under ? '' : ''}${e.path}${e.under ? '/ (everything in it)' : e.folder ? '/' : ''}${e.name && !e.path.includes('/') ? ' (any file named so)' : ''}`).join(', ');
  return `Keeps: ${names} (not deleted, renamed or moved). Covered: Bunny's own commands. Not covered: a program or script Bunny runs that deletes inside it, and tools outside Bunny's commands. Emptying a file is an edit: say "don't change" for contents. Say "you can delete it now" to lift this.`;
}

/** What limits.js folds in: the empty write rule that carries a keep rule alone (it limits no write). */
export const keepOnlyRule = (keepRule) => ({ keepOnly: true, keepRule, broad: false, allowMode: false, allow: [], allowNouns: [], lifted: [], protect: [], protectNouns: [], protectExt: [], protectTests: false, unapplied: [], partial: '', outputs: { folders: [], files: [] }, quote: keepRule.quote, noCode: false, noCommands: false });

/** The whole chip: the write limit's (when there is one) and the keep limit's. */
export function fullChip(rule) {
  if (!rule) return '';
  if (rule.keepOnly) return keepChip(rule);
  return `${ruleChip(rule)}${rule.keepRule ? ` ${keepChip(rule)}` : ''}`;
}
