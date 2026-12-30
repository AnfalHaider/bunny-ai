/**
 * v0.1.20 piece B: called after every tool result. It feeds the evidence the checklist, the plan and the questions work from (what ran, what was written, what was read), and passes
 * the address of a page the tools read to the source ledger (piece G's sawSource). A hook never stops the reply: it only records.
 */
import { sawSource, triedUrl } from './research.js';
import { tickFromEvidence } from './checklist.js';
import { readFileSync, opendirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isSecretPath } from './limits.js';
import { staleNote } from './staleValue.js'; // v0.1.23 C
import { writeRefusal } from '../writeLimit.js';
import { keepsPath } from '../keepLimit.js';

const URL_TOOLS = new Set(['read_url', 'browser_open', 'web_fetch']);
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'make_office_file', 'save_artifact_file', 'append_file', 'create_file']);
const READ_TOOLS = new Set(['read_file', 'read_pc_file', 'view_file', 'read_image']);
const NOT_WORK = new Set(['update_tasks', 'ask_user', 'find_tools', 'request_capability']);
const DECLINED = /^(?:The person (?:declined|did not allow|did not answer)|Blocked by your permission rule)/i; // a read or write the person declined or a rule blocked: it never counts as read or written
const REFUSED = /^(?:ERROR\b|The person (?:declined|did not allow)|Blocked by your permission rule|.{0,80}\bwas not run\b|.{0,80}\bis not available in this reply\b|The person did not answer)/s;

const READ_ONLY = new Set(['cat', 'type', 'get-content', 'gc', 'more', 'less', 'head', 'tail', 'grep', 'rg', 'select-string', 'sls', 'findstr', 'echo', 'write-host', 'write-output', 'ls', 'dir', 'get-childitem', 'gci', 'pwd', 'cd', 'set-location', 'sl', 'pushd', 'popd', 'where', 'which', 'wc', 'find', 'stat', 'file', 'test-path', 'get-item', 'get-location', 'true', 'cls', 'clear']);
const READ_ONLY_GIT = new Set(['log', 'show', 'diff', 'status', 'blame', 'branch', 'remote', 'ls-files', 'rev-parse', 'config']);
/** The parts of a (chained) command that run something: not cat/Get-Content/grep/ls/echo, not git log/show/diff/status, not cd. Joined; '' when none. */
function invokedPart(command) {
  return String(command ?? '').split(/&&|\|\||;|\||\r?\n/).map((s) => s.trim()).filter(Boolean).filter((seg) => {
    const [first, second] = seg.replace(/^[(&.\s]+/, '').split(/\s+/);
    const word = String(first ?? '').replace(/^.*[\\/]/, '').toLowerCase();
    if (!word) return false;
    if (READ_ONLY.has(word)) return false;
    if (word === 'git' && READ_ONLY_GIT.has(String(second ?? '').toLowerCase())) return false;
    return true;
  }).join(' && ');
}
const TEST_COMMAND = /\b(?:tests?|testing|pytest|py\.test|jest|vitest|mocha|rspec|phpunit|unittest|gate)\b/i;
const RUNNER_OUTPUT = /ℹ tests\s+\d+|\b\d+\s+(?:passing|failing|passed|failed)\b|\bTests:\s+\d+|\bRan \d+ tests?\b|\btest result: \w+\. \d+ passed|^\s*[✔✖] .+\(\d+(?:\.\d+)?ms\)/im; // the runner's own pass and fail lines count too (the summary line can be cut off)
// v0.1.21 review: never a refusal. A file at the top of the folder named like a rules file gets a note, and only when the person wants rules Bunny itself should follow.
const RULES_FILE = /^(?:project-?|team-?|my-?)?(?:rules|instructions|conventions|guidelines)(?:\.(?:txt|md|markdown))?$/i;
const FOR_BUNNY = /\b(?:rules|instructions|conventions|guidelines)\s+(?:file|for you|for bunny|you (?:must|should|need to) follow)|\b(?:you|bunny)\s+(?:must|should|need to|have to|to)\s+follow\b|\bfollow\b[^.\n]{0,30}\b(?:rules|instructions)\b|\bput the rules\b|\b(?:working|folder|project)\s+rules\b|\brules for (?:this|the) (?:folder|project)\b|\bagents\.md\b/i;
const wantsBunnyRules = (typed) => FOR_BUNNY.test((Array.isArray(typed) ? typed : []).join('\n'));
// v0.1.22 fix 4: at the first write of a file the request asks for, a note naming the files of a small folder that were never opened (never a refusal, once).
const NOUN = '(?:files?|notes?|teams?|docs?|documents?|pages?|items?|tasks?|folders?|ones?|of them)';
const WHOLE = new RegExp(`\\beverything\\b|\\b(?:each|every|all(?: the| of the| my| our)?|the whole|the entire|whole|entire)\\s+(?:single\\s+)?${NOUN}\\b|\\bgo(?:ing)? through\\b|\\blook(?:ing)? (?:through|at the folder)\\b|\\bread (?:through|the (?:whole |entire )?folder)\\b|\\ball of (?:it|them)\\b`, 'i');
const TEXT_FILE = /\.(?:md|markdown|txt|csv|tsv|json|ya?ml|toml|ini|html?|xml|log|rst|js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|rb|php|sh|ps1|css)$/i;
const CODE_EXT = /\.(?:js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|rb|php|sh|ps1|css|html?)$/i;
const SKIP_DIR = /^(?:node_modules|dist|build|coverage|__pycache__|out-tsc|target|vendor)$/i;
const RULE_FILES = /^(?:agents|claude|gemini)\.md$/i; // Bunny itself puts a folder's rules file before the model
// words that take a file or folder out of the request: from the word to the end of its sentence is the excluded part
const EXCLUDER = /\b(?:but not|not from|not in|except(?: for)?|apart from|other than|excluding|exclude|outside|instead of|rather than|besides|avoid|omit|ignoring|ignore|skipping|skip|without|do(?:n'?t| not) include|leave\b[^;!?\n]{0,60}?\balone|(?:don'?t|do not|never|no need to)\s+(?:open|read|look at|look in|touch|check|use|go into))\b/i;
const READER = /\b(?:cat|type|get-content|gc|head|tail|more|less|grep|rg|select-string|sls|findstr|sed|awk|python3?|node|bash|sh|pwsh|powershell|cmd|ruby|perl|xargs)\b/i;
const MAX_FILES = 30; // a small folder: a person can ask for "everything" in it and mean it; a bigger one is a repository, where nothing is said
const slash = (p) => String(p ?? '').replace(/\\/g, '/').replace(/[\u2018\u2019]/g, "'"); // a phone types the curly apostrophe
const relPath = (root, p) => { let r = slash(p); const base = slash(root).replace(/\/$/, ''); if (base && r.toLowerCase().startsWith(`${base.toLowerCase()}/`)) r = r.slice(base.length + 1); return r.replace(/^\.\//, '').toLowerCase(); };
const nameHit = (text, f) => { const lf = f.toLowerCase(); const base = lf.split('/').pop(); return text.includes(lf) || text.includes(base); };
/** The readable text files of the chat's folder (relative, forward slashes), or null when it is not small. */
function textFilesOf(root, canRead) {
  const out = []; let seen = 0;
  const walk = (dir, rel, depth) => {
    const d = opendirSync(dir); // entry by entry: a huge folder is stopped at the cap, never read whole
    try {
      for (let e = d.readSync(); e; e = d.readSync()) {
        if ((seen += 1) > 2000) return false;
        if (e.name.startsWith('.')) continue;
        if (e.isDirectory()) { if (depth < 3 && !SKIP_DIR.test(e.name) && canRead(`${rel}${e.name}`) && walk(join(dir, e.name), `${rel}${e.name}/`, depth + 1) === false) return false; }
        else if (e.isFile() && TEXT_FILE.test(e.name) && canRead(`${rel}${e.name}`)) { out.push(`${rel}${e.name}`); if (out.length > MAX_FILES) return false; }
      }
    } finally { d.closeSync(); }
    return true;
  };
  try { return walk(root, '', 0) === false ? null : out; } catch { return null; }
}
// a swap ("instead of", "rather than"), or "don't touch" speaking of the REST in general: nothing about what to read. "Don't touch the private notes" is a leave-out like any other.
const SWAP = /^(?:instead of|rather than)$/i;
const DONT_TOUCH = /^(?:don['’]?t|do not|never|no need to)\s+touch$/i;
// what is left of a "don't touch" sentence once the verb and the words for the rest are taken out: a content word left = something specific is named (and matched no file): the silence stays
const REST_FILLER = new Set(['the', 'and', 'for', 'but', 'just', 'please', 'else', 'other', 'rest', 'files', 'file', 'things', 'thing', 'documents', 'document', 'here', 'there', 'this', 'that', 'folder', 'project', 'now', 'all', 'any', 'anything', 'everything', 'not', 'only']);
const namesSomethingSpecific = (span, verb) => span.slice(verb.length).replace(new RegExp(THE_REST.source, 'gi'), ' ').split(/[^a-z0-9]+/).some((w) => w.length >= 3 && !REST_FILLER.has(w));
const THE_REST = /\b(?:anything|everything) else\b|\bthe rest\b|\bany other (?:files?|things?|documents?)\b|\bother files\b/i;
/** Which files the person left out ("but not payments/", "ignore old.md", "skip the archive"): { out: Set of files } or null when a leave-out cannot be matched to anything (then no note). */
function leftOut(typed, files, loose = false) { // loose: only the "not opened yet" note passes over a swap or a general "don't touch the rest"; every other reader (the stale-value note) is strict
  const out = new Set();
  for (const sentence of slash(typed).toLowerCase().split(/[.;!?]+(?=\s|$)|[;\n]+/)) { // v0.1.23: a dot inside a file name ("leave old.md alone") does not end the sentence
    const at = EXCLUDER.exec(sentence); if (!at) continue;
    const span = sentence.slice(at.index); let hit = false;
    for (const f of files) {
      const lf = f.toLowerCase(); const parts = lf.split('/'); const stem = parts.at(-1).replace(/\.[^.]+$/, '');
      const dirs = parts.slice(0, -1).filter((d) => d.length >= 3);
      if (nameHit(span, lf) || (stem.length >= 3 && new RegExp(`\\b${stem.replace(/[^\w]/g, '\\$&')}\\b`).test(span)) || dirs.some((d) => new RegExp(`\\b${d.replace(/[^\w]/g, '\\$&')}\\b(?!/[\\w.-])`).test(span))) { out.add(lf); hit = true; }
    }
    if (!hit) { if (loose && (SWAP.test(at[0]) || (DONT_TOUCH.test(at[0]) && THE_REST.test(span) && !namesSomethingSpecific(span, at[0])))) continue; return null; } // v0.1.23: "don't touch anything else" and "instead of ..." say nothing about what to read; a leave-out of reading (skip, ignore, without ...) that matches no file keeps the silence
  }
  return out;
}
/** v0.1.23 C: may this file be NAMED in the stale-value note? Not when any standing limit of the chat covers it: asked of the code that enforces the limits (writeRefusal for don't change / don't touch / only change X, keepsPath for delete / rename / move). A refusal or any doubt: not listed. */
function listableUnderLimits(rule) {
  if (!rule) return () => true;
  return (rel) => { try { return !writeRefusal(rule, rel, rel) && !keepsPath(rule, rel); } catch { return false; } };
}
/** Records (no folder work here) what may have opened files other than read_file: the command text, the content search's result. The matching is done once, at the write. */
function openedBy(b, name, args, result) {
  if (name === 'run_command' || name === 'start_process') {
    const cmd = slash(args?.command).toLowerCase().slice(0, 4000);
    if (READER.test(cmd) || /[*?]/.test(cmd) || /\b(?:for|foreach|foreach-object|while|xargs)\b|%\s*\{/.test(cmd)) b.readUnclear = true; // cannot tell what such a command read
    if ((b.cmdTexts ??= []).length < 200) b.cmdTexts.push(cmd);
  } else if (name === 'search_files' && (b.searchTexts ??= []).length < 50) b.searchTexts.push(slash(result).toLowerCase().slice(0, 50000));
}
function unreadNote(ctx, b, path) {
  const root = typeof ctx.root === 'string' ? ctx.root : '';
  if (b.unreadNoted || !root || !path || CODE_EXT.test(path)) return undefined;
  const typed = (Array.isArray(ctx.typed) ? ctx.typed : []).join('\n');
  const lowTyped = slash(typed).toLowerCase();
  const rel = relPath(root, path);
  if (!rel || !(lowTyped.includes(rel) || lowTyped.includes(rel.split('/').pop()))) return undefined; // not a file the request names
  b.unreadNoted = true; // once, at the first write of a named file
  if (b.readUnclear) return undefined;
  if (typeof ctx.canReadFile !== 'function') return undefined; // no read gate to ask: no walk, no note
  const files = textFilesOf(root, ctx.canReadFile); if (!files?.length) return undefined; // the only folder walk of the reply: here, at the first write of a named file
  const skip = leftOut(typed, files, true); if (!skip) return undefined; // a leave-out that cannot be matched to files: no note
  const written = new Set([...b.written, path].map((p) => relPath(root, p)));
  const all = files.filter((f) => { const l = f.toLowerCase(); return !written.has(l) && !skip.has(l) && !isSecretPath(f) ; });
  if (!all.length) return undefined;
  const attached = (Array.isArray(ctx.attached) ? ctx.attached : []).map((n) => slash(n).toLowerCase());
  const opened = new Set(b.readFiles.map((p) => relPath(root, p)));
  for (const f of all) { const l = f.toLowerCase(); if ((b.cmdTexts ?? []).some((c) => nameHit(c, l)) || (b.searchTexts ?? []).some((c) => c.includes(l))) opened.add(l); }
  const logged = new Set([...(ctx.readLog?.keys?.() ?? [])].map((k) => String(k).toLowerCase())); // what the chat read or wrote in earlier messages
  const key = (f) => resolve(join(root, f)).toLowerCase();
  const isOpened = (f) => { const l = f.toLowerCase(); return opened.has(l) || logged.has(key(f)) || RULE_FILES.test(l.split('/').pop()) || attached.some((a) => a === l || a === l.split('/').pop()); };
  const unread = all.filter((f) => !isOpened(f));
  if (!unread.length) return undefined;
  let listed = unread;
  if (!WHOLE.test(lowTyped)) {
    // v0.1.23: without the words for the whole, a small folder (up to 8 files), or a file next to one already opened, still gets the note, unless the person named the files to use
    if (all.some((f) => lowTyped.includes(f.toLowerCase()) || lowTyped.includes(f.toLowerCase().split('/').pop()))) return undefined; // "from team.md": the others are not wanted
    if (all.some((f) => CODE_EXT.test(f) || /(?:^|\/)package\.json$/i.test(f))) return undefined; // a code folder stays as it was: nothing is said without the words for the whole
    const dirOf = (f) => f.toLowerCase().split('/').slice(0, -1).join('/');
    const openedDirs = new Set([...opened].map(dirOf));
    listed = all.length <= 8 ? unread : unread.filter((f) => openedDirs.has(dirOf(f)));
    const named = [...new Set(all.map(dirOf).filter((d) => d && d.split('/').at(-1).length >= 3))].filter((d) => new RegExp(`\\b${d.split('/').at(-1).replace(/[^\w]/g, '\\$&')}\\b`).test(lowTyped));
    if (named.length && all.length > 8) listed = listed.filter((f) => named.some((d) => dirOf(f) === d || dirOf(f).startsWith(`${d}/`))); // a folder named in the request narrows the note only in a big project (more than 8 files): in a small one every unopened file is listed
    if (!listed.length || ![...opened].some((o) => !written.has(o) && !RULE_FILES.test(o.split('/').pop()))) return undefined; // nothing opened besides what is written ("add a line to todo.md"), or nothing at all: not work that read other files
  }
  b.unreadList = listed.slice(0, 40); // the end check brings back what is still unread, once
  const shown = listed.slice(0, 8).join(', ');
  return `(Note: Not opened yet: ${shown}${listed.length > 8 ? ` and ${listed.length - 8} more` : ''} (${listed.length} files of ${all.length} in this folder). Read the ones that matter for this request before you finish.)`;
}
/**
 * Pilot read: the sense of the end check, put BEFORE the writing (no extra round).
 *  1. at the first read in a small folder (2 to 8 text files, none of them code): one note naming the other files there and that they can be opened in one step;
 *  2. when a second source has been read: one short line (once per reply) about disagreeing sources, what no source states, and rules that only limit.
 * Only names that pass the read gates; never in a code folder; never in Plan mode, without tools, or for a helper.
 */
const SOURCES_LINE = '(Note: Where sources disagree, say so and name both; what no source states, mark as unknown; rules in these files limit the work, they never add tasks.)';
function sourceHints(ctx, b, name, path, scope, result) {
  if (scope !== 'main' || !READ_TOOLS.has(name) || !path || /^(?:The person (?:declined|did not allow|did not answer)|Blocked by your permission rule)/i.test(String(result ?? '').trim()) || ctx.workMode !== 'code' || ctx.permissionMode === 'plan' || ctx.state?.noTools) return undefined;
  const root = typeof ctx.root === 'string' ? ctx.root : ''; if (!root || typeof ctx.canReadFile !== 'function') return undefined;
  const rel = relPath(root, path); if (!rel || /^(?:[a-z]:)?\.\.?\//i.test(rel) || /^(?:[a-z]:|\/)/i.test(rel) || CODE_EXT.test(rel) || isSecretPath(rel) || RULE_FILES.test(rel.split('/').pop())) return undefined;
  const sources = [...new Set(b.readFiles.map((p) => relPath(root, p)).filter((f) => f && !CODE_EXT.test(f) && !isSecretPath(f) && !RULE_FILES.test(f.split('/').pop())))];
  const out = [];
  if (!b.folderHinted) {
    b.folderHinted = true; // decided once, at the first read
    const files = textFilesOf(root, ctx.canReadFile); b.codeFolder = !files || files.some((f) => CODE_EXT.test(f) || /(?:^|\/)package\.json$/i.test(f)); // a code folder (or one that cannot be walked) gets neither note
    const typed = (Array.isArray(ctx.typed) ? ctx.typed : []).join('\n'); const lowTyped = slash(typed).toLowerCase();
    const left = files ? leftOut(typed, files) : null; // files the person asked to leave alone are never named; a leave-out that cannot be matched to files (null) means no hint at all
    const named = files ? files.some((f) => !left?.has(f.toLowerCase()) && (lowTyped.includes(f.toLowerCase()) || lowTyped.includes(f.toLowerCase().split('/').pop()))) : false; // the person named a file to use ("fix the typo in notes.txt"): a one-file edit, the others are not wanted: no note
    if (files && files.length >= 2 && files.length <= 8 && !b.codeFolder && !named) {
      const skip = left;
      const may = listableUnderLimits(ctx.state?.limits ?? null);
      const other = skip ? files.filter((f) => !sources.includes(f.toLowerCase()) && !skip.has(f.toLowerCase()) && !isSecretPath(f) && !RULE_FILES.test(f.split('/').pop()) && ctx.canReadFile(f) && may(f)) : [];
      if (other.length) { b.hintedFolder = true; out.push(`(Note: Other files in this folder: ${other.join(', ')}. Open them in one step with read_file paths ${JSON.stringify(other)} if they matter for this request.)`); }
    }
  }
  if (sources.length >= 2 && !b.sourcesHinted && b.codeFolder === false) { b.sourcesHinted = true; out.push(SOURCES_LINE); }
  return out.join(' ') || undefined;
}
const hashOf = (s) => { let h = 5381; for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `${s.length}:${h}`; };

// v0.1.22: project facts at a code write. A note (never a refusal) when the text written does not fit how the project's package.json says its .js files work, and once for the first test file.
const CODE_FILE = /\.(?:js|mjs|cjs)$/i;
const TEST_FILE = /(?:[.\-_](?:test|spec)\.[cm]?js$|(?:^|\/)(?:tests?|__tests__)\/[^/]+\.[cm]?js$)/i;
/** The text without block comments and whole-line // comments (linear: no backtracking over an unterminated comment). */
function withoutComments(text) {
  let out = '', i = 0; const s = String(text);
  for (;;) { const a = s.indexOf('/*', i); if (a < 0) { out += s.slice(i); break; } out += s.slice(i, a); const z = s.indexOf('*/', a + 2); if (z < 0) break; i = z + 2; }
  return out.replace(/^[ \t]*\/\/.*$/gm, '');
}
/** CommonJS in use: a require( call outside comments, or module.exports / exports.x ASSIGNED. Code guarded with "typeof module" (written for the browser and Node) is not judged. If in doubt: no. */
function usesRequire(text) {
  const code = withoutComments(text);
  if (/\btypeof\s+(?:module|exports|require)\b/.test(code)) return false;
  return /(?:^|[^\w.$])require\s*\(/.test(code) || /(?:^|[^\w.$])module\.exports\s*=(?!=)/.test(code) || /(?:^|[^\w.$])exports\.\w+\s*=(?!=)/.test(code);
}
const USES_IMPORT = /^[ \t]*(?:import\s*(?:[\w${*]|['"])|export\s+(?:default|const|let|var|function|class|async|\{|\*))/m;
const BUNDLER = /^(?:next|react|react-dom|preact|vite|webpack|rollup|esbuild|parcel|vue|nuxt|svelte|@sveltejs\/.+|astro|solid-js|gatsby|@remix-run\/.+|expo|react-native|@angular\/core|jest|@babel\/core|ts-node|tsx|bun|@types\/bun)$/; // bundlers, frameworks and transformers: they check or rewrite the file themselves, or allow require in an ES module
/** The nearest package.json at or above the file's folder, inside the chat's folder: { dir, type, test } or null. Read once per folder per chat. */
function projectFacts(ctx, b, path) {
  const root = typeof ctx.root === 'string' ? ctx.root : '';
  if (!root) return null;
  try {
    const cache = (b.pkgFacts ??= {});
    const parts = String(path).split('/').filter((p) => p && p !== '.');
    if (parts.some((p) => p === '..') || /^[a-z]:/i.test(path)) return null;
    parts.pop();
    for (let n = parts.length; n >= 0; n -= 1) {
      const rel = parts.slice(0, n).join('/');
      if (!(rel in cache)) {
        let facts = null;
        try {
          if (typeof ctx.canReadFile !== 'function' || (rel && !ctx.canReadFile(rel)) || !ctx.canReadFile(rel ? `${rel}/package.json` : 'package.json')) throw new Error('not readable'); // a protected or hidden package.json is not read
          const pkg = JSON.parse(readFileSync(join(root, rel, 'package.json'), 'utf8'));
          const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies });
          // type: only what is WRITTEN ("module" or "commonjs"); a missing "type" says nothing (bundled code and current Node both run import in .js files without it)
          facts = { dir: rel, type: pkg.type === 'module' || pkg.type === 'commonjs' ? pkg.type : null, test: typeof pkg.scripts?.test === 'string' ? pkg.scripts.test.slice(0, 120) : '', bundler: names.some((n) => BUNDLER.test(n)) || typeof pkg.scripts?.build === 'string' };
        } catch { facts = null; }
        cache[rel] = facts;
      }
      if (cache[rel]) return cache[rel];
    }
  } catch { /* a note is never worth a failure */ }
  return null;
}
function factsNote(ctx, b, name, args, path) {
  if (WRITE_TOOLS.has(name) && /(?:^|\/)package\.json$/i.test(path)) delete b.pkgFacts; // a write to a package.json: the facts are read again next time
  if (!CODE_FILE.test(path) || !['write_file', 'create_file', 'edit_file'].includes(name)) return undefined;
  const facts = projectFacts(ctx, b, path);
  if (!facts) return undefined;
  const text = String(args?.content ?? args?.new_text ?? args?.text ?? '');
  if (/\bcreateRequire\b/.test(text)) return undefined; // require is made by hand here: nothing to say
  const ext = /\.(mjs|cjs|js)$/i.exec(path)[1].toLowerCase();
  const esm = ext === 'mjs' || (ext === 'js' && facts.type === 'module');
  const where = facts.dir ? `${facts.dir}/package.json` : 'package.json';
  const run = facts.test ? ` Its test command is "${facts.test}".` : '';
  let note;
  // A bundler or framework in the project (a dependency such as next, react, vite, webpack, vue, svelte, or a build script) means .js files may be checked by it, not by Node: no note about them. If in doubt, no note.
  const quiet = ext === 'js' && facts.bundler;
  if (esm && !quiet && usesRequire(text) && !USES_IMPORT.test(text)) note = `(Note: ${path} is an ES module (${ext === 'mjs' ? 'a .mjs file' : `${where} has "type": "module"`}), where require and module.exports are not defined. Use import/export, or give the file a .cjs name if it must be CommonJS.${run})`;
  else if (ext === 'js' && facts.type === 'commonjs' && !quiet && USES_IMPORT.test(text) && !usesRequire(text)) note = `(Note: ${path} is CommonJS (${where} has "type": "commonjs"), where import and export fail. Use require/module.exports, or give the file a .mjs name.${run})`;
  if (!note && TEST_FILE.test(path) && !b.testFactsNoted) {
    const kind = facts.type === 'module' ? `has "type": "module", so .js files are ES modules` : facts.type === 'commonjs' ? `has "type": "commonjs", so .js files are CommonJS` : '';
    if (kind) note = `(Note: ${where} ${kind}.${run})`; else if (facts.test) note = `(Note: ${where}:${run.replace(/^ Its/, ' its')})`;
  }
  if (note && TEST_FILE.test(path)) b.testFactsNoted = true;
  return note;
}

const ADD_ANYWHERE =/\b(?:add|append|prepend|insert)\b/i;
// log, note, record and write count as adding only as a clause's first word ("Read the change log" and "Is there a log entry" are not adding)
const ADD_FIRST = /^(?:please\s+|then\s+|now\s+|also\s+|and\s+|just\s+)*(?:(?:log|note|record|put)\b|write\s+(?:one |a |an |the |another )?(?:new |short )?(?:line|entry|row|bullet|item|note)s?\b)/i;
const CHECKING = /\b(?:check|verify|confirm|see if|make sure|has|is there|does)\b/i;
const CHANGING = /\b(?:fix|change|update|edit|replace|rename|correct|rewrite|remove|delete|tick|mark)\b/i;
const MAKING = /\b(?:write|create|make|save|generate|draft)\b/i;
const clauses = (t) => String(t ?? '').split(/[.,;:?!\n]+|\s+(?:and|then)\s+/i).map((c) => c.trim()).filter(Boolean);
/** What kind of job a text asks for: add (a line to a file), check (look, nothing to write), change, make, or nothing clear. */
function jobOf(text) {
  const cs = clauses(text);
  if (cs.some((c) => ADD_ANYWHERE.test(c) || ADD_FIRST.test(c))) return 'add';
  if (CHECKING.test(text)) return 'check';
  if (CHANGING.test(text)) return 'change';
  if (MAKING.test(text)) return 'make';
  return null;
}
/** What a model stuck on rereading a file should do instead: the tool that does the job, from the open step and what the person typed. */
function unchangedLine(ctx, path) {
  const name = String(path).split('/').pop();
  const open = (ctx.state.tasks ?? []).find((t) => !t.done);
  const job = jobOf(open?.text) ?? jobOf((ctx.typed ?? []).at(-1));
  const next = ''; // v0.1.23 A1: no open step is named to the model: it is the harness's record, not the model's job
  const how = job === 'add' ? 'To add your line (or lines) to it: append_file (path, text; where: end, start, or after a heading). Do not read it again.'
    : job === 'change' ? 'To change part of it: edit_file (old text, new text). Do not read it again.'
      : job === 'make' ? 'To write a file: write_file. Do not read it again.'
        : 'You have what you need from it. Do not read it again: answer from what you read, or go on with your plan.';
  return `${name} is unchanged since you read it (it is still as shown above in this chat). ${how}${job === 'check' ? '' : next}`;
}

/** Did the tool give the page? A browser open shows it under "Page:"; a fetch gives text that is neither an error nor a refusal. */
function wasRead(name, result) {
  const text = typeof result === 'string' ? result : String(result?.content ?? '');
  if (name === 'browser_open') return /^Page: /m.test(text);
  return !REFUSED.test(text) && !DECLINED.test(text);
}
/** Bunny AI's own address on this PC (`port` is the one it serves on): never a source. */
function isOwnAddress(url, port) {
  if (!port) return false;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`);
    return /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(u.hostname) && u.port === String(port);
  } catch { return false; }
}

/** The compaction or a cut of the conversation took earlier reads out of the model's sight: a reread gives the content as normal. */
export function forgetReads(ctx, scope = 'main') { if (ctx?.state?.b?.readSeen) delete ctx.state.b.readSeen[scope]; }

/**
 * Called after every tool result. Returns a sentence to add to that result, { replace } to send instead of it (v0.1.21: a repeated identical read), or nothing.
 * It also ticks the plan from the record (ctx.state.tasks, ctx.state.tasksTicked): the caller shows the new list.
 */
export function afterTool(ctx, name, args, result, scope = 'main') {
  if (URL_TOOLS.has(name) && typeof args?.url === 'string') triedUrl(ctx, args.url); // the search rule waits for the attempt, not for success
  if (URL_TOOLS.has(name) && typeof args?.url === 'string' && wasRead(name, result)) {
    const url = /^https?:/i.test(args.url) ? args.url : /^Page: .* — (\S+)$/m.exec(String(result?.content ?? result))?.[1] ?? args.url; // typed without http://: the address the page itself gives
    if (!isOwnAddress(url, ctx.ownPort)) sawSource(ctx, url, result); // the page text feeds piece G's link and name checks
  }
  const b = (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false });
  if (NOT_WORK.has(name)) { tickFromEvidence(ctx); return undefined; }
  const text = typeof result === 'string' ? result : '';
  { const tried = String(args?.path ?? args?.file ?? args?.file_path ?? '').replace(/\\/g, '/'); if (READ_TOOLS.has(name) && tried) (b.tried ??= []).push(tried); } // read_file was tried on it, whatever came back
  // A failed edit: the model is told to read the file again, so that read gives the content, not "unchanged".
  if ((name === 'edit_file' || name === 'multi_edit') && /^ERROR\b/.test(text)) {
    const plain = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
    const seen = b.readSeen?.[scope];
    const edited = plain(args?.path ?? '');
    for (const key of Object.keys(seen ?? {})) if (plain(key.split('|')[0]) === edited) delete seen[key];
  }
  if (REFUSED.test(text)) return undefined; // a refusal is not work: it must not make a step look done
  b.tools += 1;
  const path = String(args?.path ?? args?.file ?? args?.file_path ?? '').replace(/\\/g, '/');
  let rulesNote;
  let unread;
  // v0.1.22: the file's own name is judged, at any depth (repo/rules.md is a rules file too); in a subfolder the note says AGENTS.md belongs at the top of the folder, not there
  if (WRITE_TOOLS.has(name) && path && RULES_FILE.test(path.split('/').pop()) && wantsBunnyRules(ctx.typed)) rulesNote = `(Note: Bunny loads a folder's rules from AGENTS.md at the top of the folder${path.includes('/') ? ` (not from inside ${path.split('/').slice(0, -1).join('/')}/)` : ''}, so ${path} is not read by itself. If these are rules for Bunny to follow, put them in AGENTS.md too (edit the existing one, keep what is there).)`;
  // v0.1.22: a second append to the same file in one task gets a note. It states what happened and leaves the decision to the model; it never claims what the person asked for.
  let addNote;
  // Only a real add counts (the result starts with "Added"), and only the SAME line (after trimming) added again gets the note: two different lines in a row may be wanted.
  if (name === 'append_file' && path && /^Added\b/.test(text)) {
    const key = path.replace(/^\.\//, '').toLowerCase();
    const before = ((b.appended ??= {})[key] ??= []);
    const line = String(args?.text ?? '').split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';
    if (line && before.includes(line)) addNote = `(Note: You already added a line to ${path} in this task: ${line.slice(0, 100)}. Add again only if a second line is wanted.)`;
    before.push(line);
  }
  // v0.1.22: a write that SUCCEEDED, in the tool's own words (a refusal never gets here; an empty write is not one)
  if (WRITE_TOOLS.has(name) && path && (/^(?:Wrote|Added|Edited|Created|Saved|Replaced|Appended|Updated)\b/.test(text) || (['make_office_file', 'save_artifact_file', 'create_file'].includes(name) && text.trim() && !/^(?:ERROR|The tool failed)/.test(text)))) (b.okWrites ??= []).push(path);
  if (WRITE_TOOLS.has(name) && path && !DECLINED.test(text.trim())) { b.written.push(path); b.writesSinceTest = (b.writesSinceTest ?? 0) + 1; }
  if (WRITE_TOOLS.has(name) && path && !REFUSED.test(text) && (b.addedLen ?? 0) < 400_000) { // the words THIS reply put into files (not what was already there): the end check looks for values among them
    const bits = [args?.content, args?.text, args?.new_text, ...(Array.isArray(args?.edits) ? args.edits.map((e) => e?.new_text) : [])].filter((x) => typeof x === 'string'); for (const x of bits) { (b.addedText ??= []).push(x.slice(0, 100_000)); b.addedLen = (b.addedLen ?? 0) + Math.min(x.length, 100_000); }
  }
  if (READ_TOOLS.has(name) && path && !DECLINED.test(text.trim())) b.readFiles.push(path);
  if (READ_TOOLS.has(name) && path && !REFUSED.test(text) && (b.readTextLen ?? 0) < 1_500_000) { (b.readText ??= []).push(`${path}\n${text.slice(0, 200_000)}`); b.readTextLen = (b.readTextLen ?? 0) + Math.min(text.length, 200_000); } // what was really read, for the end check's look for values that stand nowhere
  if (URL_TOOLS.has(name) || name === 'web_search') b.usedWeb = true;
  if ((name === 'list_files' || name === 'find_files') && !REFUSED.test(text) && (b.readTextLen ?? 0) < 1_500_000) { (b.readText ??= []).push(text.slice(0, 50_000)); b.readTextLen = (b.readTextLen ?? 0) + Math.min(text.length, 50_000); } // the names of files are part of what was read
  try { openedBy(b, name, args, text); } catch { b.readUnclear = true; }
  if (['write_file', 'append_file', 'create_file', 'make_office_file', 'save_artifact_file'].includes(name) && path) { try { unread = unreadNote(ctx, b, path); } catch { /* a note is never worth a failure */ } }
  { const w = /^Words read from the picture \(([^,)]+)/.exec(text); if (READ_TOOLS.has(name) && w) (b.wordsOnly ??= []).push(w[1].trim()); } // a picture read as words only: this model cannot see pictures
  if (name === 'run_command' || name === 'start_process') {
    if (!/^\[could not start/.test(text)) {
      b.ran += 1;
      const cmd = String(args?.command ?? '').toLowerCase();
      (b.rawCmds ??= []).push(cmd); // every command as typed, whatever it did: a step about a file is unclear when a command may have written it (fix 6)
      // v0.1.21 review 2: a command counts for a "run X" step only when it finished cleanly (no exit code, no stop) and INVOKED something: the part of a chain that
      // only reads, searches or lists does not count. A program started and still running counts (it is up). A command that ran and failed is kept apart, for the end check.
      const doing = invokedPart(cmd);
      const code = /\[exit code ([1-9]\d*)|\bfinished with exit code ([1-9]\d*)/.exec(text);
      const stopped = /^\[stopped\b|\[stopped after/.test(text);
      // a program started and still up is the app / server / site / program running
      if (doing && !code && !stopped) (b.cmds ??= []).push(name === 'start_process' && /still running/i.test(text) ? `${doing} [running app server site program service]` : doing);
      else if (doing && code) (b.failedCmds ??= []).push({ cmd: doing, code: code[1] ?? code[2] });
      // v0.1.21 review: a test run is a test runner whose OUTPUT shows tests ran (never the exit code alone)
      if (TEST_COMMAND.test(cmd) && RUNNER_OUTPUT.test(text)) {
        if ((b.tests ?? 0) > 0 && (b.writesSinceTest ?? 0) > 0) b.reruns = (b.reruns ?? 0) + 1;
        b.tests = (b.tests ?? 0) + 1; b.writesSinceTest = 0;
      }
    }
  }
  if (/screenshot/i.test(name)) b.shots += 1;
  if (name === 'remember') b.noted = (b.noted ?? 0) + 1;
  tickFromEvidence(ctx);
  if (READ_TOOLS.has(name) && path && text) {
    // per agent (a helper's read was never shown to the main model, nor the reverse), and per range
    const key = `${path}|${args?.start_line ?? ''}|${args?.end_line ?? ''}`;
    const seen = ((b.readSeen ??= {})[scope] ??= {});
    const mark = hashOf(text);
    const again = seen[key] === mark;
    seen[key] = mark;
    // v0.1.21 L5: from the second identical read the content is NOT sent again (the model reads it, sees its own text, and reads it again): the file is said to be unchanged and the
    // tool that does the job is named. The replacement is what the model gets; after "Keep going" the next identical read gets the same.
    if (again) return { replace: unchangedLine(ctx, path) };
  }
  // v0.1.23 C: after an edit that replaced a value, the files where the old value still stands (a note only; never an edit, never a refusal)
  let stale;
  if ((name === 'edit_file' || name === 'multi_edit') && /^Edited\b/.test(text)) {
    try {
      const edits = name === 'multi_edit' ? (Array.isArray(args?.edits) ? args.edits : []) : [args];
      stale = staleNote({ root: typeof ctx.root === 'string' ? ctx.root : '', typed: ctx.typed, leftOut, mayList: listableUnderLimits(ctx.state?.limits ?? null), canRead: typeof ctx.canReadFile === 'function' ? ctx.canReadFile : undefined, path }, (b.stale ??= { noted: new Set(), count: 0 }), edits);
    } catch { /* a note is never worth a failure */ }
  }
  let hints; try { hints = sourceHints(ctx, b, name, path, scope, text); } catch { /* a note is never worth a failure */ }
  return [rulesNote, addNote, factsNote(ctx, b, name, args, path), unread, stale, hints].filter(Boolean).join(' ') || undefined; // fixed order: rules, add, facts, unread, stale
}
