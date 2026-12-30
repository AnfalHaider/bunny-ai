/**
 * Workspace tools: what the model may do inside the folder a chat works in.
 *
 * Every path is resolved against the chosen folder and refused if it leaves it
 * (including through "..", an absolute path, or a symlink that points outside).
 * Tools are split by risk so the permission mode can decide what runs freely:
 *   read  - list_files, read_file, search_files, find_files
 *   edit  - write_file, edit_file, multi_edit, append_file
 *   run   - run_command
 */
import { homedir } from 'node:os';
import { isTable, readCsv, tooLargeForTable } from './csvRead.js';
import { buildQr, describeQr, qrToolDefinition, validateQr } from './qrMake.js';
import { execFile, spawn } from 'node:child_process';
import { gitPath, powershellPath, safeEnv, taskkillPath } from './safeExec.js';
import { promptAtEnd, WAITING_COMMAND_ERROR } from './processes.js';
import { looksSecret, realKeys } from './secretLike.js';
import { isSecretPath } from './harness/limits.js';
import { clip } from './clip.js';
import { isLinkedElsewhere, inPackageStore, LINKED } from './linked.js';
import { syntaxNote } from './syntaxNote.js';
import { readChecked, withFile } from './checkedFile.js';
import { findAll, replaceAt, REPLACE_CAPS } from './replace.js';
import { isExampleEnv, isProtectedProjectPath } from './permissionRules.js';
import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { documentKind, readDocument, pictureType, readPicture, PICTURE_MAX_BYTES, ZIP_LIMITS } from './documents.js';
import { readTextInPictures } from './ocr.js';
import { globMatcher } from './glob.js';
import { checkEnvironment } from './environment.js';
import { createContext, Script } from 'node:vm';
import { fetchLimited } from './download.js';
import { shellHint, looksLikeServer } from './shellFit.js';
import { numberLines, parseRun, stripLineNumbers, createReadRecord } from './lineNumbers.js';
import { picturesWordsResult } from './capabilityHelp.js';
import { LIMITS as OFFICE_LIMITS, OFFICE_TOOLS, OfficeError, buildOffice, describeOffice, imageInfo, madeLine, officeToolDefinitions, validateOffice } from './officeMake.js';

const LOOKS_NUMBERED = ' (note: this text has line numbers like a read; if they came from one, write it again without them)';
const NUMBERS_LEFT_OUT = ' (the line numbers a read shows are not part of the file: they were left out of your text)';
const MAX_READ = 200_000;          // characters returned from one read
const MAX_LIST = 400;              // entries in one listing
const MAX_MATCHES = 80;            // search hits
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'out', 'coverage', '__pycache__', '.venv']);
const COMMAND_TIMEOUT_MS = 120_000;
const MAX_COMMAND_SECONDS = 600;   // the longest a run_command may be given (W6-17)
const KEEP_OUTPUT = 2_000_000;     // characters of command output kept; the app saves the whole of it in .bunny/notes
const REGEX_TIMEOUT_MS = 1000;     // one file's scan with a model-written regular expression
const REGEX_BUDGET_MS = 5000;      // all of one search's regex time together (files just under the limit must not add up to minutes)
const MAX_EDIT_BYTES = 20_000_000; // an edit may not grow a file past this
// Nobody can answer a prompt from a command Bunny runs: tools are told not to ask.
export const NON_INTERACTIVE = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', npm_config_yes: 'true', NO_UPDATE_NOTIFIER: '1' };

/**
 * Said before every command the model runs. In Windows PowerShell 5.1 "curl" is
 * Invoke-WebRequest, which can stop on a hidden Internet Explorer prompt; the real
 * curl.exe ships with Windows, so curl means that. Web requests skip the IE engine,
 * and progress bars (which slow output to a crawl) are off.
 */
export const POWERSHELL_PRELUDE = [
  "$ProgressPreference = 'SilentlyContinue'",
  "$PSDefaultParameterValues['Invoke-WebRequest:UseBasicParsing'] = $true",
  'Remove-Item Alias:curl -ErrorAction SilentlyContinue',
  'Remove-Item Alias:wget -ErrorAction SilentlyContinue',
  // > and Out-File write UTF-16 in Windows PowerShell 5.1, which nothing else reads well; and
  // programs' output is read as UTF-8 so their words do not come back garbled.
  "$PSDefaultParameterValues['Out-File:Encoding'] = 'utf8'",
  "$PSDefaultParameterValues['Set-Content:Encoding'] = 'utf8'",
  "$PSDefaultParameterValues['Add-Content:Encoding'] = 'utf8'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  '$OutputEncoding = [Text.Encoding]::UTF8',
].join('; ');

/**
 * A text file as words, whatever it was saved as: UTF-8 (with or without a byte-order mark)
 * or UTF-16, which is what Windows PowerShell 5.1 writes with > .
 */
export const NOT_UTF8 = 'This file is not saved as UTF-8, so I have not changed it.';
/**
 * The bytes of a file that is about to be changed, as text that writes back to exactly those bytes: UTF-8, with or without its mark, or UTF-16 with its mark (the mark stays in the text).
 * Anything else is refused: a guess would damage the file.
 */
function textToChange(buf) {
  const wide = (buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff);
  const big = buf[0] === 0xfe;
  const bytes = (s) => { if (!wide) return Buffer.from(s, 'utf8'); const b = Buffer.from(s, 'utf16le'); return big ? b.swap16() : b; };
  let text;
  if (!wide && buf.includes(0)) throw new Error(NOT_UTF8); // zero bytes with no mark: UTF-16 without one reads as valid UTF-8, and adding to it would mix the two
  try { text = new TextDecoder(wide ? 'utf-16le' : 'utf-8', { fatal: true, ignoreBOM: true }).decode(wide && big ? Buffer.from(buf).swap16() : buf); } catch { throw new Error(NOT_UTF8); }
  if (!bytes(text).equals(buf)) throw new Error(NOT_UTF8);
  return { text, bytes, marked: text.startsWith('\uFEFF') };
}

const TOO_BIG = 'This file is over 20 MB, so I have not changed it.';
/** A file's bytes, for changing it: its size is looked at first, so a huge file is never pulled into memory. */
async function readToChange(abs) {
  if ((await stat(abs)).size > MAX_EDIT_BYTES) throw new Error(TOO_BIG);
  return readFile(abs);
}

export const RESERVED_NAME = 'That name is reserved by Windows, so Bunny will not use it. Choose another file name.';
const STREAM_NAME = 'That name is reserved by Windows (or holds a hidden stream), so Bunny will not use it. Choose another file name.';
const DEVICE_NAME = /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(COM|LPT)[1-9\u00b9\u00b2\u00b3])$/i;
/** The words that refuse a path for its spelling alone, or null. Windows reads these names as devices, with or without an extension, trailing dots or spaces. */
function nameRefusal(path, below = path) {
  // Every part of the path: Windows reads "NUL\x" as the device too.
  const reserved = String(below ?? '').split(/[\\/]/).some((part) => DEVICE_NAME.test(part.replace(/[. ]+$/, '').split('.')[0].trimEnd()));
  if (reserved) return RESERVED_NAME;
  // Any colon after the drive letter names a stream ("a.txt:x", "a.txt::$DATA"): data a person does not see, and a way round a rule written for the file's name.
  return String(path ?? '').replace(/^[A-Za-z]:/, '').includes(':') ? STREAM_NAME : null;
}

export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  return buf.toString('utf8');
}

/**
 * Windows PowerShell 5.1 has no && or ||. Models write them all the time, so a chain is
 * rewritten into the form 5.1 understands: a && b  ->  a; if ($?) { b }. Quoted text is left alone.
 */
export function translateChains(command) {
  // A trailing "&" (run in the background) is not PowerShell 5.1 syntax and fails with AmpersandNotAllowed.
  // run_command refuses it with a pointer to start_process; start_process is already the background form.
  if (endsInBackground(command)) command = command.replace(/\s*&\s*$/, '');
  const parts = [];
  const ops = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      current += ch;
      if (ch === '`' && i + 1 < command.length) { current += command[i + 1]; i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    const two = command.slice(i, i + 2);
    if (two === '&&' || two === '||') { parts.push(current.trim()); ops.push(two); current = ''; i += 1; continue; }
    current += ch;
  }
  parts.push(current.trim());
  if (!ops.length || parts.some((x) => !x)) return command;
  let out = parts[parts.length - 1];
  for (let i = ops.length - 1; i >= 0; i -= 1) {
    out = ops[i] === '&&' ? `${parts[i]}; if ($?) { ${out} }` : `${parts[i]}; if (-not $?) { ${out} }`;
  }
  return out;
}

/** Does the command end with an unquoted single "&" (a background job in bash)? */
export function endsInBackground(command) {
  let quote = null;
  let last = '';
  let before = '';
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === '`' && i + 1 < command.length) { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; before = last; last = ch; continue; }
    if (/\s/.test(ch)) continue;
    before = last;
    last = ch;
  }
  return !quote && last === '&' && before !== '&';
}

export const TOOL_RISK = {
  list_files: 'read', read_file: 'read', search_files: 'read', find_files: 'read', check_environment: 'read',
  write_file: 'edit', edit_file: 'edit', multi_edit: 'edit', append_file: 'edit', download_file: 'edit',
  make_word: 'edit', make_excel: 'edit', make_powerpoint: 'edit', // OFFICE-MAKE: they write one file, so they are edit tools like write_file
  make_qr: 'edit',
  replace_in_files: 'edit', // writes many files after one list; offered separately (replaceToolDefinition)
  run_command: 'run',
};

/** Offered apart from the rest: not to helpers, not to a model on this PC, not in Plan mode. */
export const replaceToolDefinition = () => ({ type: 'function', function: { name: 'replace_in_files',
  description: 'Replace one piece of plain text in every file of the folder that holds it (no patterns; case matters). The person sees the list of files and counts. Use it to rename something across files; for one file use edit_file.',
  parameters: { type: 'object', properties: { find: { type: 'string', description: 'The exact text to find' }, replace: { type: 'string', description: 'The text to put there' }, only: { type: 'string', description: 'Only files matching this pattern, e.g. "*.js,src/**"' } }, required: ['find', 'replace'] } } });

/** Tool definitions in the OpenAI function format the chat layer already uses. */
export function workspaceToolDefinitions(risks = ['read', 'edit', 'run']) {
  const fn = (name, description, properties, required) => ({
    type: 'function',
    function: { name, description, parameters: { type: 'object', properties, required } },
  });
  const all = [
    fn('list_files', 'List files and folders in the workspace (relative paths). Skips .git, node_modules and build output.',
      { path: { type: 'string', description: 'Folder relative to the workspace root. Default "."' },
        depth: { type: 'integer', description: 'How many levels deep, 1 to 4. Default 2' } }, []),
    fn('read_file', 'Read a file from the workspace: text and code, and documents (PDF, Word, Excel, PowerPoint, OpenDocument, RTF, old .doc/.xls/.ppt) as their text, with the words in their pictures. Optionally a line range. Pictures (PNG, JPEG…) too: you get the words recognised in them, and the picture itself if the model can look at pictures. Text and code come back with a line number on every line ("12: text"); cite those numbers when you name a line. The numbers are not part of the file: never type them into an edit or a file you write. A .csv or .tsv file comes back as a table (rows and columns counted, start_line and end_line are data rows); raw: true gives its own lines, which an edit needs.',
      { path: { type: 'string' }, paths: { type: 'array', items: { type: 'string' }, description: 'Several files in one step, instead of path (up to 12). Each is read as a file of its own, with the same rules; one that is refused is named and the others go on. start_line and end_line are for a single path.' }, start_line: { type: 'integer' }, end_line: { type: 'integer' }, raw: { type: 'boolean', description: 'For .csv and .tsv: the file\'s own lines instead of the table' } }, []),
    fn('search_files', 'Search file contents in the workspace. By default query is plain text, case-insensitive; set regex for a regular expression and case_sensitive for exact case. '
      + 'include / exclude are file patterns such as "*.js", "src/**" or "*.{ts,tsx}" (comma-separated for several). context adds lines around each match. '
      + 'output: "lines" (path:line: text, the default), "files" (only the names of files that match) or "counts" (matches per file). '
      + 'Skips .git, node_modules, build output and binary files, and says so when it stops at the limit.',
      { query: { type: 'string', description: 'Text, or a regular expression when regex is true' },
        path: { type: 'string', description: 'Folder (or one file) to search, default "."' },
        regex: { type: 'boolean', description: 'Treat query as a regular expression' },
        case_sensitive: { type: 'boolean', description: 'Match case exactly. Default false' },
        include: { type: 'string', description: 'Only files matching this pattern, e.g. "*.js,src/**"' },
        exclude: { type: 'string', description: 'Skip files matching this pattern, e.g. "*.test.js"' },
        context: { type: 'integer', description: 'Lines to show before and after each match, 0 to 10' },
        output: { type: 'string', enum: ['lines', 'files', 'counts'], description: 'Result shape. Default "lines"' },
        limit: { type: 'integer', description: 'Most results to return, up to 1000. Default 80' } }, ['query']),
    fn('find_files', 'Find files by name pattern, newest first. pattern examples: "**/*.test.js", "src/**", "*.{ts,tsx}", "README*" (a pattern with no / matches the file name at any depth). Skips .git, node_modules and build output. Use it to locate files; use search_files to look inside them.',
      { pattern: { type: 'string', description: 'File pattern, comma-separated for several' },
        path: { type: 'string', description: 'Folder to search in, default "."' },
        limit: { type: 'integer', description: 'Most files to return, up to 1000. Default 100' } }, ['pattern']),
    fn('check_environment', 'Check which of node, npm, git and python (and their versions) are installed, compare them with what the project asks for (package.json engines, .nvmrc, .python-version, pyproject.toml, runtime.txt, .tool-versions) and get plain advice. Read-only; installs nothing. Call it once before installing a project\'s packages.',
      { path: { type: 'string', description: 'Folder inside the workspace to inspect. Default "."' } }, []),
    fn('write_file', 'Create or overwrite a whole text file in the workspace. Send a long file in parts: write the first part here, then add the rest with append_file.',
      { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
    fn('download_file', 'Download a file from an http or https address into the workspace (up to 50 MB, public addresses only). Returns the saved path, size and content type.',
      { url: { type: 'string', description: 'http or https address' }, path: { type: 'string', description: 'Where to save it, relative to the workspace root' } }, ['url', 'path']),
    fn('edit_file', 'Replace an exact snippet in a file. old_text must appear exactly once, unless replace_all is true, which replaces every occurrence (renaming a variable, say).',
      { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' },
        replace_all: { type: 'boolean', description: 'Replace every occurrence of old_text. Default false' } }, ['path', 'old_text', 'new_text']),
    fn('multi_edit', 'Apply several exact replacements to ONE file in order, all or nothing: if any one fails, the file is left untouched. One Undo covers all of them. Each edit sees the result of the ones before it.',
      { path: { type: 'string' },
        edits: { type: 'array', description: 'The replacements, applied in order (at most 50)',
          items: { type: 'object', properties: { old_text: { type: 'string' }, new_text: { type: 'string' }, replace_all: { type: 'boolean' } }, required: ['old_text', 'new_text'] } } }, ['path', 'edits']),
    fn('append_file', 'Add text to a file that already exists, without sending the whole file and without matching any old text: at the end (the default), at the start, or right after a given line or heading (newest-on-top logs: where "after", after the heading). '
      + 'Use it to add a line to a log, a list, a notes file. The file keeps its own line endings and its final newline. It asks the person the same way edit_file does, and one Undo takes it back. A file that is not there is refused: make it with write_file.',
    { path: { type: 'string' }, text: { type: 'string', description: 'What to add: one line or several' },
      where: { type: 'string', enum: ['end', 'start', 'after'], description: 'Default end. after: put it right after the line named in "after"' },
      after: { type: 'string', description: 'For where "after": the exact line or heading to put it after (one line of the file)' } }, ['path', 'text']),
    fn('run_command', 'Run a command yourself and get its output (2 minute limit by default; pass timeout_seconds, up to 600, for a long build or install). It runs in Windows PowerShell 5.1: '
      + 'set variables with $env:NAME = "value", and separate commands with ; (&& and || are translated for you; a trailing & is not allowed: use start_process for anything that keeps running). '
      + 'Each call starts fresh in the workspace folder: cd does not carry over, so pass cwd to run somewhere else.',
      { command: { type: 'string' }, cwd: { type: 'string', description: 'Folder inside the workspace to run in, e.g. "rea". Default: the workspace folder' }, timeout_seconds: { type: 'integer', description: 'How long it may run before it is stopped: 1 to 600 seconds. Default 120.' } }, ['command']),
  ];
  all.push(...officeToolDefinitions({ code: true })); all.push(qrToolDefinition());
  return all.filter((d) => risks.includes(TOOL_RISK[d.function.name]));
}

/** A short, human line for the transcript: "Read src/app.js". */

function findAnyLineEnd(text, old) {
  if (!text.includes('\r\n') && !old.includes('\r\n')) return [];
  const want = old.replaceAll('\r\n', '\n'); const view = text.replaceAll('\r\n', '\n');
  const cuts = []; for (let i = text.indexOf('\r\n'); i !== -1; i = text.indexOf('\r\n', i + 2)) cuts.push(i - cuts.length);
  const real = (p) => { let lo = 0, hi = cuts.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (cuts[mid] < p) lo = mid + 1; else hi = mid; } return p + lo; };
  const found = []; for (let at = view.indexOf(want); at !== -1; at = view.indexOf(want, at + want.length)) found.push({ start: real(at), end: real(at + want.length) });
  return found;
}
function missHint(text, old, neu) {
  if (neu.trim().length > 7 && (text.includes(neu) || findAnyLineEnd(text, neu).length)) return ' new_text is already in the file, so this edit may be done already: read the file before trying again.';
  if (text.length > 2_000_000) return ' Read the file again and copy the exact text.';
  const words = (line) => line.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  const want = old.split(/\r?\n/).filter((l) => words(l).length).slice(0, 40).map((l) => new Set(words(l)));
  if (!want.length) return '';
  const where = new Map();
  want.forEach((set, i) => { for (const w of set) where.set(w, [...(where.get(w) ?? []), i]); });
  const lines = text.split(/\r?\n/);
  const like = lines.map((line) => { // which lines of old_text share at least 60% of their words with this line
    const mine = new Set(words(line)); const hits = new Map();
    for (const w of mine) for (const i of where.get(w) ?? []) hits.set(i, (hits.get(i) ?? 0) + 1);
    return [...hits].filter(([i, n]) => n / Math.max(want[i].size, mine.size) >= 0.6).map(([i]) => i);
  });
  let best = { at: -1, score: 0 };
  for (let at = 0; at < lines.length; at += 1) {
    if (!like[at].length) continue;
    const seen = new Set();
    for (let k = at; k < Math.min(lines.length, at + want.length + 2); k += 1) for (const i of like[k]) seen.add(i);
    if (seen.size > best.score) best = { at, score: seen.size };
  }
  if (best.at < 0 || best.score * 2 < want.length) return ' Read the file again and copy the exact text.';
  const shown = lines.slice(best.at, best.at + Math.min(12, want.length + 2)).map((l, i) => `${best.at + i + 1}: ${l.length > 200 ? `${l.slice(0, 200)}...` : l}`);
  return ` The closest lines in the file are:\n${shown.join('\n')}\nCopy the text exactly as it is there, without the line numbers.${firstDifference(old, lines, like, best.at, want.length)}`;
}
/** The first line of old_text that is not the file's line at the same place, both shown. The two are lined up on old_text's first line with words. */
function firstDifference(old, lines, like, from, count) {
  const mine = old.split(/\r?\n/);
  const first = Math.max(0, mine.findIndex((l) => /[\p{L}\p{N}_]/u.test(l)));
  let at = from;
  for (let k = from; k < Math.min(lines.length, from + count + 2); k += 1) if (like[k].includes(0)) { at = k; break; }
  const cut = (l) => (l.length > 200 ? `${l.slice(0, 200)}...` : l);
  for (let i = 0; i < mine.length; i += 1) {
    const line = lines[at - first + i];
    if (line !== undefined && mine[i].trimEnd() !== line.trimEnd()) return `\nThe first line that differs: your line: ${cut(mine[i])}; the file's line ${at - first + i + 1}: ${cut(line)}`;
  }
  return '';
}
/** A file that looks like it holds a key or password anywhere in it (looked at in pieces, so a big ordinary file is not counted as one). */
const holdsSecret = (text) => { for (let i = 0; i < text.length; i += 100_000) if (looksSecret(text.slice(i, i + 101_000))) return true; return false; };
function findNear(text, old, wholeLines = false) {
  const flat = (s) => s.replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D\u201F]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00A0\u2007\u202F\u2009\u200A]/g, ' ');
  const a = flat(text); const b = flat(old);
  const found = []; for (let at = wholeLines ? -1 : a.indexOf(b); at !== -1; at = a.indexOf(b, at + b.length)) found.push({ start: at, end: at + b.length });
  if (found.length) return found;
  const want = b.split(/\r?\n/).map((l) => l.trimEnd()); const lines = []; let at = 0;
  for (const l of a.split('\n')) { lines.push({ start: at, line: l.replace(/\r$/, '').trimEnd(), end: at + l.replace(/\r$/, '').length }); at += l.length + 1; }
  const last = want.length - 1; const hits = [];
  for (let i = 0; i + last < lines.length; i += 1) {
    if (want.every((w, k) => (k === last && w === '') || lines[i + k].line === w)) hits.push({ start: lines[i].start, end: want[last] === '' ? lines[i + last].start : lines[i + last].end });
  }
  return hits.every((h, i) => h.end > h.start && (i === 0 || h.start >= hits[i - 1].end)) ? hits : [];
}
function withEndsOf(neu, part) { const ends = part.match(/\r?\n/g) ?? ['\n']; let i = 0; return neu.replace(/\r?\n/g, () => ends[Math.min(i++, ends.length - 1)]); }

export function describeToolCall(name, args = {}) {
  switch (name) {
    case 'list_files': return `List ${args.path || '.'}`;
    case 'read_file': return `Read ${args.path}`;
    case 'search_files': {
      const q = String(args.query ?? '').slice(0, 60);
      return `Search ${args.regex ? `/${q}/` : `"${q}"`}${args.path && args.path !== '.' ? ` in ${args.path}` : ''}${args.include ? ` (${String(args.include).slice(0, 40)})` : ''}`;
    }
    case 'find_files': return `Find ${String(args.pattern ?? '').slice(0, 60)}${args.path && args.path !== '.' ? ` in ${args.path}` : ''}`;
    case 'check_environment': return `Check environment${args.path && args.path !== '.' ? ` in ${args.path}` : ''}`;
    case 'write_file': return `Write ${args.path}`;
    case 'make_word': case 'make_excel': case 'make_powerpoint': return describeOffice(name, args);
    case 'make_qr': return describeQr(args);
    case 'download_file': return `Download ${String(args.url ?? '').slice(0, 100)} to ${args.path}`;
    case 'append_file': return `Add to ${args.path}`;
    case 'edit_file': return `Edit ${args.path}${args.replace_all ? ' (all occurrences)' : ''}`;
    case 'multi_edit': return `Edit ${args.path} (${Array.isArray(args.edits) ? args.edits.length : 0} changes)`;
    case 'replace_in_files': return `Replace "${String(args.find ?? '').slice(0, 40)}" in files${args.only ? ` (${String(args.only).slice(0, 40)})` : ''}`;
    case 'run_command': return `Run ${String(args.command ?? '').slice(0, 120)}${Number(args.timeout_seconds) > 120 ? ` (up to ${Math.round(Math.min(600, Number(args.timeout_seconds)) / 60 * 10) / 10} min)` : ''}`;
    default: return name;
  }
}

const FOLDER_VARIABLES = 'localappdata|appdata|userprofile|homedrive|homepath|home';
/** A command's text with the variables that lead to the person's folders written out (%X%, $env:X, ${env:X}, $HOME, ~). Stops careless commands only: a shell has other ways to build a path. */
function withFolderVariables(text, env = process.env) {
  const home = env.USERPROFILE || env.HOME || homedir();
  const value = (name) => env[name.toUpperCase()] || (/^(?:home|userprofile)$/i.test(name) ? home : '');
  return text
    .replace(new RegExp(`%(${FOLDER_VARIABLES})%|\\$\\{env:(${FOLDER_VARIABLES})\\}|\\$env:(${FOLDER_VARIABLES})(?![\\w])`, 'gi'), (all, a, b, c) => value(a ?? b ?? c) || all)
    .replace(/\$(?:\{home\}|home(?!\w))|(?<=^|[\s=(,;:])~(?=[\\/\s;)|]|$)/gi, () => home);
}

/** Is this a folder the workspace can use? */
export async function checkFolder(folder) {
  const raw = String(folder ?? '').trim();
  if (!raw || !isAbsolute(raw)) return { ok: false, reason: 'Give the full path of a folder, for example D:\\Projects\\my-app.' };
  try {
    const info = await stat(raw);
    if (!info.isDirectory()) return { ok: false, reason: 'That path is a file, not a folder.' };
    return { ok: true, folder: await realpath(raw) };
  } catch {
    return { ok: false, reason: 'That folder does not exist.' };
  }
}

/** The git branch the folder is on, or null. */
export function gitBranch(folder) {
  return new Promise((done) => {
    // W29-1: git by its absolute path, never a bare name looked up in the project folder first; the project's fsmonitor never runs
    const program = gitPath();
    if (!program) { done(null); return; }
    execFile(program, ['-c', 'core.fsmonitor=false', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd: folder, timeout: 5000, windowsHide: true, shell: false, env: safeEnv() }, (err, stdout) => {
      done(err ? null : String(stdout).trim() || null);
    });
  });
}

/** How many files git says are changed in the folder (modified, added, deleted, untracked), or null when it is not a git folder. */
export function gitChangedCount(folder) {
  return new Promise((done) => {
    const program = gitPath();
    if (!program) { done(null); return; }
    execFile(program, ['-c', 'core.fsmonitor=false', 'status', '--porcelain'], { cwd: folder, timeout: 5000, windowsHide: true, shell: false, env: safeEnv(), maxBuffer: 4 << 20 }, (err, stdout) => {
      done(err ? null : String(stdout).split('\n').filter((l) => l.trim()).length);
    });
  });
}

const PICTURES_PER_REPLY = 8; // v0.1.20 piece A: pictures one reply may look at

/** One line for the model, only when there is something to say. */
export const notTextLine = (n) => (n ? `\n${n} file${n === 1 ? " that isn't text was" : "s that aren't text were"} not searched.` : '');

/** beforeWrite(absolutePath) runs before a file is written or edited (for undo). */
export function createWorkspace(rootFolder, { protect = [], allow = [], envRunner = undefined, beforeWrite = null, writeLimit = null, readLog = null, onCommand = null, signal = null, hidden = null, askFirst = null, clock = Date.now, allowLoopback = process.env.BUNNY_ALLOW_LOOPBACK_DOWNLOAD === '1' } = {}) {
  const root = resolve(rootFolder);

  // S-3 (Security baseline 0.1.4): Bunny's own secrets (the provider keys and sign-in tokens, the account file) are never reachable by the agent's tools, whatever folder the chat works in:
  // read, write, list, search and shell, by REAL path (so a junction or symlink to them is no way in). `protect` is a list of absolute paths, each a folder or a file.
  const lower = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const protectedPaths = [...new Set(protect.flatMap((p) => { const out = [lower(resolve(p))]; try { out.push(lower(realpathSync(p))); } catch { /* not made yet */ } return out; }))];
  // `allow`: folders inside a protected one that stay reachable: a chat's own working copy (W2-9) lives under the data folder, and only that chat may use it
  const allowedPaths = [...new Set(allow.flatMap((p) => { const out = [lower(resolve(p))]; try { out.push(lower(realpathSync(p))); } catch { /* gone */ } return out; }))];
  const within = (t, p) => t === p || t.startsWith(`${p}/`);
  const isProtected = (abs) => { const t = lower(abs); return protectedPaths.some((p) => within(t, p)) && !allowedPaths.some((a) => within(t, a)); };
  const PROTECTED = 'That is where Bunny keeps its own secrets (provider keys and sign-in tokens). They are not available to Bunny\'s tools.';
  /** BEST EFFORT, not a wall: a command that names a protected path in the obvious spellings it can be typed in (a shell can still build a path from pieces; what stops that is the Windows account, not this check) (slashes either way, quotes or backticks inside, 8.3 style folder names are caught by the real-path test above for the file tools). */
  const namesProtected = (command) => {
    let text = withFolderVariables(String(command ?? '').replace(/[`'"^]/g, '')).replace(/\\/g, '/').toLowerCase();
    for (const a of allowedPaths) text = text.split(a).join('/'); // the chat's own copy may be named
    return protectedPaths.some((p) => text.includes(p)) || (protectedPaths.length > 0 && (/[.]secret\b/.test(text) || /bunnyai\/(secrets|account[.]json)/.test(text) || /\/secrets\/[0-9a-f]{16,}/.test(text)));
  };

  /** A missing file in plain words: the path as written, never the full one, and up to three names beside it that look like it. */
  async function noSuch(path, target) {
    const stem = (n) => n.toLowerCase().replace(/\.[^.]*$/, '');
    const want = stem(basename(target));
    let near = [];
    try {
      const folder = dirname(target);
      if (folder === root || folder.startsWith(root + sep)) near = (await readdir(folder)).filter((n) => stem(n) && (stem(n).includes(want) || want.includes(stem(n))))
        .map((n) => show(join(folder, n))).filter((rel) => canRead(rel) && !isSecretPath(rel)).slice(0, 3);
    } catch { /* no such folder either */ }
    return `There is no file or folder "${String(path).slice(0, 200)}" here.${near.length ? ` Did you mean: ${near.join(', ')}?` : ''}`;
  }

  /** May the file system's own path of an open file be read or changed? The same places inside() refuses, asked again of where the handle really is. */
  async function stillInside(real) {
    const realRoot = await realpath(root);
    if (isProtected(real)) throw new Error(PROTECTED);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error('This path points outside the workspace folder');
    const parts = relative(realRoot, real).split(sep);
    return parts;
  }
  const notGit = async (real) => { if ((await stillInside(real)).some((p) => /^(\.git|git~\d+)$/i.test(p.replace(/[. ]+$/, '')))) throw new Error('This path points into .git, which Bunny does not change.'); };
  // .env.example and its two siblings: nothing that looks like a real key is put into them, by any tool. Every write comes through held() (and writeNew).
  const REAL_KEY = 'This file is for placeholders, and that text looks like a real key, token or password, so I have not written it. Write a placeholder such as YOUR_KEY_HERE.';
  const asText = (buf) => (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf[0] === 0xfe && buf[1] === 0xff ? Buffer.from(buf).swap16().toString('utf16le') : buf.toString('utf8').replace(/\0/g, ''));
  const exampleFile = async (abs) => isExampleEnv(abs) || isExampleEnv(await realpath(abs).catch(() => ''));
  const noRealKey = (was, bytes) => { const old = new Set(realKeys(asText(was))); if (realKeys(asText(bytes)).some((k) => !old.has(k))) throw new Error(REAL_KEY); };
  const held = async (abs, run, opts = {}) => {
    const guarded = await exampleFile(abs);
    return withFile(abs, { allowed: notGit, before: beforeWrite, ...opts }, (f) => run(guarded ? { ...f, save: async (bytes) => { noRealKey(f.existed ? await f.read() : Buffer.alloc(0), bytes); return f.save(bytes); } } : f));
  };
  /** read_file's own read: a second name is accepted only in a package folder, and never for a secrets file. */
  async function bytesOf(abs, { reading = false, max = null } = {}) {
    const realRoot = await realpath(root);
    // The place is checked first, on its own line: inside `hidden?.(...)` it would be skipped when there are no read rules.
    const allowed = async (real) => { const parts = await stillInside(real); if (hidden?.(parts.join('/'))) throw new Error('This file is closed to Bunny.'); };
    return readChecked(abs, { allowed, max, linkedOk: (real) => { const parts = relative(realRoot, real).split(sep); return reading && inPackageStore(realRoot, parts) && !isSecretPath(parts.join('/')); } });
  }

  /** The names a path adds inside the folder, so a folder above it is not judged by its name. */
  const belowRoot = (path) => (isAbsolute(String(path ?? '')) ? relative(root, resolve(String(path))) : path);

  async function inside(path = '.', { mustExist = true, reading = false } = {}) {
    const named = nameRefusal(path, belowRoot(path));
    if (named) throw new Error(named);
    const target = resolve(root, String(path || '.'));
    if (isProtected(target)) throw new Error(PROTECTED);
    const rel = relative(root, target);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`${path} is outside the workspace folder`);
    if (mustExist) {
      const real = await realpath(target).catch(async (err) => { if (err?.code !== 'ENOENT') throw err; throw Object.assign(new Error(await noSuch(path, target)), { code: 'ENOENT' }); });
      const realRoot = await realpath(root);
      if (isProtected(real)) throw new Error(PROTECTED); // a link or junction that leads to them
      if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error(`${path} points outside the workspace folder`);
      // Before anything reads it: a tool, a hint, a guard. Only read_file itself (reading) may open one in a package folder, and never a secrets file.
      const parts = relative(realRoot, real).split(sep);
      if (isLinkedElsewhere(real) && !(reading && inPackageStore(realRoot, parts) && !isSecretPath(parts.join('/')))) throw new Error(LINKED);
    } else {
      // S-LINK-1: a target that already exists as a link (a file link, a junction, one that points nowhere) is never written through: where the write lands is the link's business, not the folder's.
      const here = await lstat(target).catch((err) => { if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return null; throw err; });
      if (here?.isSymbolicLink()) throw new Error(`${path} is a link. Bunny does not write through links.`);
      if (here) { // an existing plain file: the same checks as a path that must exist
        if (isLinkedElsewhere(target)) throw new Error(LINKED);
        const real = await realpath(target);
        const realRoot = await realpath(root);
        if (isProtected(real)) throw new Error(PROTECTED);
        if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error(`${path} points outside the workspace folder`);
      }
      // A new file: its nearest existing parent must still be inside, and not Bunny's own folder.
      let parent = dirname(target);
      for (;;) {
        try {
          const real = await realpath(parent);
          const realRoot = await realpath(root);
          if (isProtected(real)) throw new Error(PROTECTED);
          if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error(`${path} points outside the workspace folder`);
          break;
        } catch (err) {
          if (err.message.includes('outside') || err.message === PROTECTED) throw err;
          const up = dirname(parent);
          if (up === parent) break;
          parent = up;
        }
      }
    }
    return target;
  }

  const show = (abs) => relative(root, abs).split(sep).join('/') || '.';

  // W6-NEW-1: a file written inside .git (a hook, the config) runs the next time the person commits, so the edit tools refuse it.
  // ".git", ".git." and ".git::$DATA" are all the same folder on NTFS, and so is its short name GIT~1.
  const GIT_SEGMENT = /^(\.git|git~\d+)(?:[. ]*|:.*)$/i;
  const inGit = (from, abs) => relative(from, abs).split(sep).some((part) => GIT_SEGMENT.test(part));
  async function refuseGit(abs, path) {
    let bad = inGit(root, abs);
    if (!bad) { // where it really leads: the nearest folder that exists, with its links resolved
      let cur = abs;
      for (let guard = 0; guard < 256 && !bad; guard += 1) {
        try {
          const real = join(await realpath(cur), relative(cur, abs));
          bad = inGit(await realpath(root), real);
          break;
        } catch {
          const up = dirname(cur);
          if (up === cur) break;
          cur = up;
        }
      }
    }
    if (bad) throw new Error(`${path} is inside .git. Bunny does not write there: a file in .git (a hook, the config) runs the next time you commit. Change it yourself in a terminal if you mean to.`);
    return abs;
  }
  /** inside(), for the tools that change a file. */
  const insideEdit = async (path, opts) => {
    const spelled = resolve(root, String(path || '.'));
    if (inGit(root, spelled)) await refuseGit(spelled, path); // said as .git, whatever else is wrong with the spelling
    const abs = await refuseGit(await inside(path, opts), path);
    // v0.1.20: a "do not change ..." the person typed (writeLimit.js), asked again on the real path at the moment of the write (a link made while a card waited)
    const why = writeLimit ? writeLimit(await canon(abs).catch(() => false), relative(root, abs)) : null;
    if (why) throw new Error(why);
    return abs;
  };

  /** The path as the file system will see it (links resolved, ".." applied), relative to the folder; null when it leaves the folder; false when it cannot be worked out (a dangling link, no permission). For the person's rules. */
  async function canon(path = '.') {
    const rest = [];
    let cur = resolve(root, String(path || '.'));
    // A path that leaves the folder is decided by its spelling alone: looking up a network share (two slashes and a host name) would reach out to that machine.
    const spelled = relative(root, cur);
    if (spelled.startsWith('..') || isAbsolute(spelled)) return null;
    for (let guard = 0; guard < 256; guard += 1) {
      try {
        const real = join(await realpath(cur), ...rest.reverse());
        const rel = relative(await realpath(root), real);
        return rel.startsWith('..') || isAbsolute(rel) ? null : (rel.split(sep).join('/') || '.');
      } catch (err) {
        // A link that points nowhere is not "a file that does not exist yet": where a write through it would land is unknown. Say so (false).
        if (err?.code !== 'ENOENT') return false;
        const link = await lstat(cur).catch(() => null);
        if (link?.isSymbolicLink()) return false;
        const up = dirname(cur);
        if (up === cur) return null;
        rest.push(basename(cur));
        cur = up;
      }
    }
    return false;
  }

  async function list_files({ path = '.', depth = 2 } = {}) {
    const start = await inside(path);
    const max = Math.min(Math.max(Number(depth) || 2, 1), 4);
    const lines = [];
    async function walk(dir, level) {
      if (lines.length >= MAX_LIST) return;
      let entries = [];
      try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      for (const e of entries) {
        if (lines.length >= MAX_LIST) { lines.push('… (more not shown)'); return; }
        if (e.isDirectory() && SKIP_DIRS.has(e.name)) continue;
        const abs = join(dir, e.name);
        if (isProtected(abs) || hidden?.(show(abs))) continue; // a path the person's rules do not let Bunny read
        lines.push(`${'  '.repeat(level)}${show(abs)}${e.isDirectory() ? '/' : ''}`);
        if (e.isDirectory() && level + 1 < max) await walk(abs, level + 1);
      }
    }
    await walk(start, 0);
    const files = lines.filter((l) => !l.endsWith('/') && !l.startsWith('…')).length;
    return (lines.join('\n') || '(empty folder)') + (files >= 2 ? '\n(read_file takes several files in one step: paths ["a", "b"].)' : '');
  }

  // RT4 (item 9): readLog (a Map kept per chat) remembers when each file was last read or written by the model, so write_file can refuse to overwrite a file the model never read
  const seenKey = (abs) => (process.platform === 'win32' ? resolve(abs).toLowerCase() : resolve(abs)); // Windows paths differ only in case
  const noteSeen = async (abs) => { if (readLog) readLog.set(seenKey(abs), await stat(abs).then((s) => s.mtimeMs, () => null)); };

  // v0.1.20 piece A: a picture file is read as a picture. ctx.vision === true: { content, images } (the model looks at it, scaled to 1,568 px, 8 a reply); ctx.vision === false: an ERROR that says so,
  // with the words in the picture (Windows text recognition); ctx.vision not given (a caller that cannot carry a picture): the words in it and a plain line that the picture itself was not attached.
  let picturesLooked = 0;
  const readRecord = createReadRecord(); // what reads in this chat returned: a write that copies one back has its numbers taken off; real numbered content is saved as typed
  async function readPictureFile(abs, ctx) {
    const name = basename(abs);
    const size = (await stat(abs)).size;
    if (size > PICTURE_MAX_BYTES) throw new Error(`${show(abs)} is ${Math.round(size / 1_000_000)} MB, too large to open as a picture (the limit is ${Math.round(PICTURE_MAX_BYTES / 1_000_000)} MB).`);
    const bytes = await readFile(abs);
    const seen = await readPicture(bytes, name, { scale: ctx.scalePicture });
    if (!seen.ok) return `ERROR: ${seen.reason} Next step: tell the person, or use a smaller copy of the picture.`;
    if (ctx.vision === true) {
      if (picturesLooked >= PICTURES_PER_REPLY) return `ERROR: ${PICTURES_PER_REPLY} pictures were already read in this reply. Next step: go on with what you have seen, and tell the person which pictures are left.`;
      picturesLooked += 1;
      return { content: seen.text, images: [seen.dataUrl] };
    }
    const words = (await readTextInPictures([seen.dataUrl]))[0];
    const wordsLine = words ? `The words in the picture (text recognised in it, not a description of it):\n${words}` : 'No words were found in it.';
    if (ctx.vision === false && words) return picturesWordsResult(seen.text.replace(/^Picture: /, ''), words, { vision: false }); // v0.1.21 L4: words only, said so, not an error
    if (ctx.vision === false) {
      return `ERROR: this model cannot look at pictures (${seen.text.replace(/^Picture: /, '')}). Next step: say so to the person and suggest a model that can (the picker marks them); do not ask them to type it out.\n${wordsLine}`;
    }
    return `${seen.text}\n(The picture itself could not be attached here, only the words in it.)\n${wordsLine}`;
  }

  async function read_file({ path, start_line, end_line, raw = false } = {}, ctx = {}) {
    if (path === undefined || path === null || String(path).trim() === '') throw new Error('read_file needs "path" (one file) or "paths" (a list of files)');
    const abs = await inside(path, { reading: true });
    if ((await stat(abs)).isDirectory()) {
      const listing = (await list_files({ path })).split('\n').slice(0, 200).join('\n');
      return `(that is a folder; its contents:)\n${listing}`;
    }
    await noteSeen(abs);
    if (pictureType(abs)) return readPictureFile(abs, ctx ?? {});
    const kind = documentKind(abs);
    let text;
    let numbered = false;
    // ctx is Bunny's own, never the call's arguments: plain is set only by readFileUrl (read_url of a file: address), which wants the file's text
    if (isTable(abs) && raw !== true && ctx?.plain !== true) {
      tooLargeForTable((await stat(abs)).size, show(abs)); // looked at before the file is opened, so a huge one is never pulled into memory
      return readCsv(await bytesOf(abs, { reading: true }), { name: abs, shownAs: show(abs), start_line, end_line });
    }
    if (kind && kind !== 'html') {
      const { size } = await stat(abs); // looked at before the file is opened, so a huge one is never pulled into memory
      if (size > ZIP_LIMITS.file) throw new Error(`${show(abs)} is ${Math.ceil(size / 1048576)} MB, too large to read (the limit is ${ZIP_LIMITS.file / 1048576} MB).`);
      const doc = await readDocument(await bytesOf(abs, { reading: true, max: ZIP_LIMITS.file }), { name: abs });
      const texts = await readTextInPictures(doc.pictures.map((p) => p.data));
      const pictures = doc.pictures.map((p, i) => `[picture ${i + 1}${p.page ? `, page ${p.page}` : ''}: ${texts[i] ? `words in it: ${texts[i]}` : 'no words found in it'}]`);
      text = [`[${doc.label}${doc.pages ? `, ${doc.pages} pages` : ''}]`, doc.note ? `(${doc.note})` : '', doc.text, ...pictures].filter(Boolean).join('\n');
    } else {
      const buf = await bytesOf(abs, { reading: true });
      const wide = (buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff);
      if (!wide && buf.subarray(0, 8192).includes(0)) return `${show(abs)} is a binary file (${buf.length} bytes), so it is not shown.`;
      text = decodeText(buf);
      numbered = ctx?.plain !== true; // v0.1.21 L3: text and code carry line numbers, the whole file as well as a range (documents, pictures and folders do not)
    }
    let first = 1;
    const hadNl = text.endsWith('\n');
    const ranged = Boolean(start_line || end_line);
    if (ranged || numbered) {
      const all = text.split('\n');
      if (all.length > 1 && all[all.length - 1] === '') all.pop(); // a final newline is not a line
      if (ranged) {
        const a = Math.max(1, Number(start_line) || 1);
        if (a > all.length) return `${show(abs)} has ${all.length} line${all.length === 1 ? '' : 's'}; there is nothing at line ${a}.`;
        const b = Math.min(all.length, Number(end_line) || all.length);
        first = a;
        text = all.slice(a - 1, b).join('\n');
        numbered = true;
      } else text = all.join('\n');
    }
    if (text.length <= MAX_READ) { if (numbered) readRecord.add({ path, first, lines: text.split('\n'), endsNl: hadNl && !ranged }); return numbered ? numberLines(text, first) : text; }
    if (!numbered) return `${text.slice(0, MAX_READ)}\n… (file truncated)`;
    // The same MAX_READ characters of the file as before (the numbers are not counted); it says where it stopped and how to read on.
    const kept = text.slice(0, MAX_READ);
    const atEnd = kept.endsWith('\n');
    const shown = kept.split('\n');
    if (atEnd) shown.pop();
    const last = first + shown.length - 1;
    readRecord.add({ path, first, lines: shown, endsNl: false });
    return `${numberLines(shown.join('\n'), first)}\n… (file cut off: stopped ${atEnd ? 'at' : 'inside'} line ${last}; read on with start_line ${atEnd ? last + 1 : last})`;
  }

  async function search_files({ query, path = '.', regex = false, case_sensitive = false, include, exclude, context = 0, output = 'lines', limit } = {}) {
    const text0 = String(query ?? '');
    if (!text0) throw new Error('search_files needs a query');
    if (text0.length > 500) throw new Error('The search text is longer than 500 characters.');
    const shape = String(output || 'lines').toLowerCase();
    if (!['lines', 'files', 'counts'].includes(shape)) throw new Error('search_files output must be "lines", "files" or "counts"');
    let re;
    try {
      re = new RegExp(regex ? text0 : text0.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), case_sensitive ? '' : 'i');
    } catch (err) {
      throw new Error(`The search pattern is not a valid regular expression: ${err.message}`);
    }
    // A pattern the model wrote can backtrack for hours ((a+)+$ over 40 letters). A literal cannot, so only a regex runs in a
    // separate context with a time limit; the limit stops the match mid-way.
    let hitsOf = (lines) => { const at = []; for (let i = 0; i < lines.length; i += 1) if (re.test(lines[i])) at.push(i); return at; };
    let regexSpent = 0;
    if (regex) {
      const sandbox = createContext({ lines: [], at: [] });
      const script = new Script(`(() => { const re = new RegExp(${JSON.stringify(re.source)}, ${JSON.stringify(re.flags)}); const at = []; for (let i = 0; i < lines.length; i += 1) if (re.test(lines[i])) at.push(i); return at; })()`);
      hitsOf = (lines) => {
        if (regexSpent >= REGEX_BUDGET_MS) throw new Error('Search stopped after 5 s in all; narrow the folder or the pattern.');
        sandbox.lines = lines;
        const began = clock();
        try { return [...script.runInContext(sandbox, { timeout: Math.max(50, Math.min(REGEX_TIMEOUT_MS, REGEX_BUDGET_MS - regexSpent)) })]; } catch (err) {
          if (err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
            // either one file took more than a second, or this was the last of the 5 seconds of pattern time the whole search gets
            throw new Error(regexSpent + Math.max(0, clock() - began) >= REGEX_BUDGET_MS - 100
              ? 'Search stopped after 5 s in all; narrow the folder or the pattern.'
              : 'Search stopped: one file took more than a second to match this pattern; simplify the pattern or narrow the folder.');
          }
          throw err;
        } finally { regexSpent += Math.max(0, clock() - began); }
      };
    }
    const around = Math.min(Math.max(Number(context) || 0, 0), 10);
    const max = Math.min(Math.max(Number(limit) || MAX_MATCHES, 1), 1000);
    const start = await inside(path);
    const wanted = globMatcher(include);
    const unwanted = exclude ? globMatcher(exclude) : () => false;
    const out = [];
    let found = 0;       // result rows counted against the limit
    let cut = false;
    let filesSeen = 0;
    const isFile = (rel) => wanted(rel) && !unwanted(rel);
    const tooBig = [];
    let linked = 0;
    const leftOut = () => (tooBig.length ? `\nNot searched (over 1 MB): ${tooBig.slice(0, 5).join(', ')}${tooBig.length > 5 ? ` and ${tooBig.length - 5} more` : ''}` : '')
      + (linked ? `\n${linked} file${linked === 1 ? ' was' : 's were'} left out because ${linked === 1 ? 'it is' : 'they are'} linked to another name.` : '');

    // Files are read a few at a time (the disk, not the CPU, is the wait), then judged in order so the output stays stable.
    async function load(abs) {
      try {
        if (isLinkedElsewhere(abs)) { linked += 1; return null; }
        const buf = await readFile(abs);
        if (buf.subarray(0, 8192).includes(0)) return null; // binary
        if (buf.length > 1_000_000) { tooBig.push(show(abs)); return null; }
        return buf.toString('utf8').split('\n');
      } catch { return null; }
    }

    /** At most 200 characters of a line; for a matching line, the 200 around the match. */
    function around200(line, hit) {
      if (line.length <= 200) return line;
      // A pattern the model wrote is not run again here (it runs only under its time limit), so only a plain text search is moved to its match.
      const at = hit && !regex ? line.search(re) : -1;
      const from = at > 120 ? Math.min(at - 80, line.length - 200) : 0;
      return `${from ? '…' : ''}${line.slice(from, from + 200)}${from + 200 < line.length ? '…' : ''}`;
    }

    function scan(abs, lines) {
      const rel = show(abs);
      if (!lines) return;
      filesSeen += 1;
      // A very long line (minified code) is judged by its first 2,000 characters.
      const hitAt = hitsOf(lines.map((l) => (l.length > 2000 ? l.slice(0, 2000) : l)));
      if (!hitAt.length) return;
      if (shape !== 'lines') {
        if (found >= max) { cut = true; return; }
        out.push(shape === 'files' ? rel : `${rel}: ${hitAt.length}`);
        found += 1;
        return;
      }
      const shown = new Set();
      const keep = [];
      for (const i of hitAt) {
        if (found >= max) { cut = true; break; }
        found += 1;
        for (let j = Math.max(0, i - around); j <= Math.min(lines.length - 1, i + around); j += 1) {
          if (!shown.has(j)) { shown.add(j); keep.push(j); }
        }
      }
      keep.sort((a, b) => a - b);
      const hitSet = new Set(hitAt);
      let prev = -2;
      for (const j of keep) {
        if (around && prev >= 0 && j > prev + 1) out.push('--');
        out.push(`${rel}${hitSet.has(j) ? ':' : '-'}${j + 1}${hitSet.has(j) ? ':' : '-'} ${around200(lines[j].replace(/\r$/, '').trim(), hitSet.has(j))}`);
        prev = j;
      }
      if (around) out.push('--');
    }

    const candidates = [];
    async function walk(dir) {
      let entries = [];
      try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const e of entries) {
        const abs = join(dir, e.name);
        if (isProtected(abs) || hidden?.(show(abs))) continue;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(abs); continue; }
        if (e.isFile() && isFile(show(abs))) candidates.push(abs);
      }
    }

    const info = await stat(start);
    if (info.isFile()) candidates.push(start); else await walk(start);
    for (let i = 0; i < candidates.length && !cut; i += 48) {
      const batch = candidates.slice(i, i + 48);
      const loaded = await Promise.all(batch.map(load));
      for (let k = 0; k < batch.length && !cut; k += 1) {
        scan(batch[k], loaded[k]);
        if (regex) await new Promise((r) => setImmediate(r)); // the event loop keeps ticking between files
      }
    }
    while (out.length && out[out.length - 1] === '--') out.pop();
    if (!out.length) return `No matches in ${filesSeen} file${filesSeen === 1 ? '' : 's'} searched.${leftOut()}`;
    if (cut) out.push(`… (stopped at the limit of ${max} ${shape === 'lines' ? 'matches' : 'files'}; narrow the search with path or include, or raise limit)`);
    return out.join('\n') + leftOut();
  }

  async function find_files({ pattern, path = '.', limit } = {}) {
    const text = String(pattern ?? '').trim();
    if (!text) throw new Error('find_files needs a pattern');
    const matches = globMatcher(text);
    const max = Math.min(Math.max(Number(limit) || 100, 1), 1000);
    const start = await inside(path);
    const found = [];
    let seen = 0;
    async function walk(dir) {
      let entries = [];
      try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const abs = join(dir, e.name);
        if (isProtected(abs) || hidden?.(show(abs))) continue;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(abs); continue; }
        if (!e.isFile() || !matches(relative(start, abs).split(sep).join('/'))) continue;
        seen += 1;
        found.push(abs);
      }
    }
    await walk(start);
    if (!found.length) return `No files match ${text}.`;
    // Newest first: what changed last is usually what is wanted. A file that vanished meanwhile sorts last.
    const dated = await Promise.all(found.map(async (abs) => ({ abs, at: await stat(abs).then((s) => s.mtimeMs, () => 0) })));
    dated.sort((a, b) => b.at - a.at || a.abs.localeCompare(b.abs));
    const lines = dated.slice(0, max).map((f) => show(f.abs));
    if (seen > max) lines.push(`… (${seen - max} more not shown; narrow the pattern or raise limit)`);
    return lines.join('\n');
  }

  /** The content to save: numbers taken off only when it is a copy of something a read in this chat returned (most lines equal, number and text); else as typed, with a note when it looks like a read. */
  function settleContent(content, path) {
    const body = String(content);
    if (!readRecord.size) return { body };
    const run = parseRun(body);
    if (!run) return { body };
    const here = path == null ? null : resolve(root, String(path)).toLowerCase();
    const rec = here === null ? null : readRecord.match(run, (p) => resolve(root, String(p)).toLowerCase() === here);
    if (!rec) return { body, note: LOOKS_NUMBERED };
    return { body: run.lines.join('\n') + (rec.endsNl ? '\n' : ''), note: NUMBERS_LEFT_OUT };
  }

  // Replace across files, in two halves with a person between them. previewReplace only reads and freezes what would change; applyReplace writes exactly that list.
  // Every file passes the same checks as one read and one write; a file that may not be shown or changed is left out of the counts and named.
  async function previewReplace({ find, replace = '', only } = {}, { allows = () => null } = {}) { // allows(rel): 'closed' (a read rule), 'kept' (an edit rule), else null
    const text = String(find ?? '');
    const into = String(replace ?? '');
    if (!text) throw new Error('replace_in_files needs the text to find');
    if (text === into) throw new Error('The text to find and the new text are the same, so nothing would change.');
    if (text.length > REPLACE_CAPS.text || into.length > REPLACE_CAPS.text) throw new Error(`The text to find and the new text are each at most ${REPLACE_CAPS.text} characters.`);
    const wanted = globMatcher(only);
    const files = [];
    const skipped = [];
    let total = 0;
    let bytes = 0;
    let sensitive = 0; // secrets and protected files: never read, only counted
    let closed = 0; // files the person's read rules close: never read or named, only counted
    let read = 0;
    let notText = 0; // not searched: pictures and other binary files, and UTF-16 with no mark. Their own number: not among the left-out files
    const began = Date.now();
    const tooMuch = () => new Error(`That would change more than Bunny does at once (${REPLACE_CAPS.files} files, ${REPLACE_CAPS.changes} changes or ${REPLACE_CAPS.allBytes / 1024 / 1024} MB of files). Narrow it to a file type with "only". Nothing was changed.`);
    async function walk(dir) {
      const entries = (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const e of entries) {
        const abs = join(dir, e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(abs); continue; }
        if (!e.isFile()) continue; // a link is never followed
        const rel = show(abs);
        if (!wanted(rel)) continue;
        (typeof signal === 'function' ? signal() : signal)?.throwIfAborted();
        // By name, BEFORE anything is read: otherwise the answer would tell whether such a file holds the text.
        if (isSecretPath(isExampleEnv(rel) ? rel.replace(/[^/]*$/, 'x') : rel) || isProtectedProjectPath(rel)) { sensitive += 1; continue; } // the three example files follow the ordinary rules
        const linked = isLinkedElsewhere(abs);
        const verdict = hidden?.(rel) ? 'closed' : allows(rel, await canon(abs).catch(() => false));
        if (verdict === 'closed' || (!linked && !canRead(rel))) { closed += 1; continue; }
        const skip = (why) => skipped.push({ path: rel, why });
        const info = await stat(abs).catch(() => null);
        if (!info) continue;
        if (linked) { skip('linked to another name'); continue; }
        if (info.size > REPLACE_CAPS.fileBytes) { skip('over 5 MB'); continue; }
        read += info.size;
        if (read > REPLACE_CAPS.readBytes || Date.now() - began > REPLACE_CAPS.readMs) throw new Error('That is too much to look through at once. Narrow it with "only". Nothing was changed.');
        const buf = await readFile(abs);
        const wide = (buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff);
        if (!wide && buf.subarray(0, 8192).includes(0)) { notText += 1; continue; }
        let file;
        try { file = textToChange(buf); } catch { if (!wide && buf.includes(0)) notText += 1; else if (buf.includes(Buffer.from(text.split(/\r?\n/)[0], 'utf8'))) skip('not saved as UTF-8'); continue; }
        const count = findAll(file.text, text).length;
        if (!count) continue;
        if (verdict === 'kept') { skip('may not be changed'); continue; }
        try { await insideEdit(rel); } catch { skip('may not be changed'); continue; }
        total += count;
        bytes += info.size;
        files.push({ path: rel, count, hash: createHash('sha256').update(buf).digest('hex') });
        if (files.length > REPLACE_CAPS.files || total > REPLACE_CAPS.changes || bytes > REPLACE_CAPS.allBytes) throw tooMuch();
      }
    }
    await walk(await inside('.'));
    return Object.freeze({ find: text, replace: into, files: Object.freeze(files.map((f) => Object.freeze(f))), total, skipped, sensitive, closed, notText });
  }

  async function applyReplace(frozen) {
    const changed = [];
    const skipped = [];
    let kept = 0; // the old text of the first files, for the syntax note
    // The undo copies first, and the record written once: writing it again after every file costs gigabytes for a large change.
    const early = new Map(); // path -> the file whose copy was taken here
    if (beforeWrite?.flush) {
      for (const { path, hash } of frozen.files) {
        try {
          const abs = await insideEdit(path);
          await held(abs, async (f) => {
            if (f.size > REPLACE_CAPS.fileBytes) return;
            const buf = await f.read();
            if (createHash('sha256').update(buf).digest('hex') === hash && await beforeWrite(abs, { existed: true, data: buf }, { later: true })) early.set(path, abs);
          }, { create: false, before: null });
        } catch { /* the writing pass says why */ }
      }
      try { await beforeWrite.flush(); } catch { for (const abs of early.values()) beforeWrite.forget?.(abs); return { changed, skipped: frozen.files.map(({ path }) => ({ path, why: 'no undo copy could be kept' })) }; }
    }
    for (const { path, count, hash } of frozen.files) {
      let before = null;
      const skip = (why) => skipped.push({ path, why });
      if ((typeof signal === 'function' ? signal() : signal)?.aborted) { skip('stopped before this file'); continue; }
      let abs;
      try { abs = await insideEdit(path); } catch { skip('may not be changed any more'); continue; }
      try {
        const why = await held(abs, async (f) => {
          if (f.size > REPLACE_CAPS.fileBytes) return 'changed since the list was made'; // grown since: never pulled into memory
          const buf = await f.read();
          if (createHash('sha256').update(buf).digest('hex') !== hash) return 'changed since the list was made';
          const file = textToChange(buf);
          before = file.text;
          try { await f.save(file.bytes(replaceAt(file.text, findAll(file.text, frozen.find), frozen.replace))); } catch (err) { return err.undo ? 'no undo copy could be kept' : err.message === REAL_KEY ? 'would put what looks like a key into an example file' : 'could not be written'; }
          return null;
        }, { create: false, before: beforeWrite && (async (...args) => { try { await beforeWrite(...args); } catch (err) { throw Object.assign(err, { undo: true }); } }) });
        if (why) { skip(why); continue; }
      } catch { skip('may not be changed any more'); continue; }
      await noteSeen(abs);
      changed.push({ path, count, ...(kept++ < 20 ? { before } : {}) });
    }
    // A copy taken ahead of a file that was then not touched must not stay: Undo would put it over whatever changed the file.
    let dropped = 0;
    for (const { path, why } of skipped) {
      if (!early.has(path)) continue;
      // After a failed write the copy goes only if the file, read through the checked handle, is still what was copied. Unreadable or changed: it stays.
      if (why === 'could not be written') {
        const listed = frozen.files.find((f) => f.path === path).hash;
        const untouched = await held(early.get(path), async (f) => f.size <= REPLACE_CAPS.fileBytes && createHash('sha256').update(await f.read()).digest('hex') === listed, { create: false, before: null }).catch(() => false);
        if (!untouched) continue;
      }
      beforeWrite.forget?.(early.get(path)); dropped += 1;
    }
    if (dropped) await beforeWrite.flush().catch(() => {}); // the record on disk loses them now, not only when the reply ends
    return { changed, skipped };
  }

  const notBunnyName = (p) => { if (/^(?:\.[\\/])?\.bunny[\\/]*$/i.test(String(p ?? '').trim())) throw new Error('.bunny is the folder Bunny keeps notes in, so no file can be named .bunny. Write the file inside it, for example .bunny/progress.md (the folder is made for you).'); };
  async function write_file({ path, content = '' } = {}, ctx = {}) {
    notBunnyName(path);
    const abs = await insideEdit(path, { mustExist: false });
    if (readLog) {
      const now = await stat(abs).catch(() => null);
      if (now?.isFile() && now.size > 0) {
        const seen = readLog.get(seenKey(abs));
        if (seen === undefined) throw new Error(`${show(abs)} already exists and you have not read it in this chat. Read it first (read_file), then edit it with edit_file or write the whole file.`);
        if (seen !== now.mtimeMs) throw new Error(`${show(abs)} changed since you read it. Read it again first, then edit it or write the whole file.`);
      }
    }
    // v0.1.21 L3: settled once, before the card (tidy); a call that was tidied is saved exactly as shown
    const settled = ctx?.tidied === true ? { body: String(content) } : settleContent(content, path);
    const body = settled.body;
    if (isExampleEnv(abs) && !(await stat(abs).catch(() => null))) noRealKey(Buffer.alloc(0), Buffer.from(body, 'utf8'));
    const old = await held(abs, async (f) => {
      if (f.size > MAX_EDIT_BYTES) throw new Error(TOO_BIG);
      const was = f.existed ? textToChange(await f.read()) : null;
      await f.save(was?.marked ? was.bytes(`\uFEFF${body.replace(/^\uFEFF/, '')}`) : Buffer.from(body, 'utf8'));
      return was;
    });
    await noteSeen(abs);
    return `Wrote ${show(abs)} (${body.split('\n').length} lines)${settled.note ?? ''}${await syntaxNote(show(abs), old?.text ?? null, body)}`;
  }

  /** v0.1.21 L5: add text to a file that exists: at the end, at the start, or after a line or heading. Same path as edit_file: the write limit, the checkpoint, one Undo. */
  async function append_file({ path, text, where = 'end', after } = {}) {
    const added = String(text ?? '').replace(/\r?\n$/, '');
    if (!added) throw new Error('append_file needs the text to add');
    const tooBig = (size) => new Error(`That addition would make ${path} about ${Math.round(size / 1e6)} MB, past the ${MAX_EDIT_BYTES / 1e6} MB limit. Nothing was changed.`);
    if (added.length > MAX_EDIT_BYTES) throw tooBig(added.length);
    const mode = String(where || 'end').toLowerCase();
    if (!['end', 'start', 'after'].includes(mode)) throw new Error('append_file where must be "end", "start" or "after"');
    const abs = await insideEdit(path, { mustExist: false });
    const info = await stat(abs).catch(() => null);
    if (!info?.isFile()) throw new Error(`${show(abs)} does not exist (or is not a file), so there is nothing to add to. Make it with write_file.`);
    return held(abs, async (f) => {
      if (f.size > MAX_EDIT_BYTES) throw new Error(TOO_BIG);
      const file = textToChange(await f.read());
      const current = file.text;
      // The text goes into the ORIGINAL string at a line boundary, with the line endings of the lines around it: nothing else in the file is rewritten (the card showed only the added lines).
      const dominant = (current.match(/\r\n/g) ?? []).length * 2 > (current.match(/\n/g) ?? []).length ? '\r\n' : '\n';
      const bom = current.startsWith('\uFEFF') ? 1 : 0;
      const lines = []; // { text, end, from, to }: end is the line's own ending ('' for a last line without one)
      for (let at = bom; at < current.length;) {
        const nl = current.indexOf('\n', at);
        const to = nl === -1 ? current.length : nl + 1;
        const raw = current.slice(at, to);
        const end = raw.endsWith('\r\n') ? '\r\n' : raw.endsWith('\n') ? '\n' : '';
        lines.push({ text: raw.slice(0, raw.length - end.length), end, from: at, to });
        at = to;
      }
      const join = (end) => added.split(/\r?\n/).join(end);
      let next;
      let where_ = 'at the end';
      if (mode === 'end') {
        const last = lines.at(-1);
        if (!last) next = current + join(dominant) + dominant;
        else if (last.end) next = current + join(last.end) + last.end;
        else next = current + dominant + join(dominant); // no final newline in the file: none added
      } else if (mode === 'start') {
        const end = lines[0]?.end || dominant;
        next = current.slice(0, bom) + join(end) + end + current.slice(bom);
        where_ = 'at the start';
      } else {
        const key = String(after ?? '').trim();
        if (!key) throw new Error('append_file with where "after" needs "after": the line or heading to put it after');
        const hits = lines.map((l, i) => (l.text.trim() === key ? i : -1)).filter((i) => i >= 0);
        if (!hits.length) {
          const near = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.text.includes(key) || (l.text.trim() && key.includes(l.text.trim()))).slice(0, 3);
          throw new Error(`No line is exactly "${key.slice(0, 80)}" in ${show(abs)}.${near.length ? ` Lines near it: ${near.map(({ l, i }) => `${i + 1}: ${l.text.trim().slice(0, 60)}`).join(' | ')}.` : ''} Give a whole line exactly as it is (read_file shows it), or add at the end.`);
        }
        if (hits.length > 1) throw new Error(`The line "${key.slice(0, 80)}" is in more than one line of ${show(abs)} (lines ${hits.slice(0, 5).map((i) => i + 1).join(', ')}). Give a line that is only there once, or add at the end.`);
        const hit = lines[hits[0]];
        next = hit.end ? current.slice(0, hit.to) + join(hit.end) + hit.end + current.slice(hit.to) : current + dominant + join(dominant);
        where_ = `after "${key.slice(0, 60)}"`;
      }
      if (next.length > MAX_EDIT_BYTES) throw tooBig(next.length);
      await f.save(file.bytes(next));
      await noteSeen(abs);
      const n = added.split(/\r?\n/).length;
      // v0.1.22: the result shows what was added (the first line, cut at 100 characters), so a later turn can tell its own line from the file's
      const first = added.split(/\r?\n/)[0].trim();
      const shown = `${first.slice(0, 100)}${first.length > 100 ? '…' : ''}${n > 1 ? ' …' : ''}`;
      return `Added ${n} line${n === 1 ? '' : 's'} to ${show(abs)} (${where_}). It now has ${next.split(/\r?\n/).length - (/\n$/.test(next) ? 1 : 0)} line${next.split(/\r?\n/).length - (/\n$/.test(next) ? 1 : 0) === 1 ? '' : 's'}. What was added: "${shown}"${await syntaxNote(show(abs), current, next)}`;
    }, { create: false });
  }

  /** OFFICE-MAKE: one new Word, Excel or PowerPoint file. Same write path as write_file: the path is inside the folder (never .git, no .., no absolute path), the checkpoint is taken before the write, one writeFile. */
  async function makeOffice(name, args = {}) {
    let spec;
    try { spec = validateOffice(name, args, { code: true }); } catch (err) { if (err instanceof OfficeError) throw new Error(err.message); throw err; }
    if (isAbsolute(spec.path) || /^[a-zA-Z]:/.test(spec.path) || spec.path.split(/[\\/]/).some((p) => p === '..')) throw new Error(`${spec.path} must be a path inside the workspace folder. Nothing was written.`);
    const abs = await insideEdit(spec.path, { mustExist: false });
    const there = await lstat(abs).then(() => true, () => false);
    if (there && !spec.overwrite) throw new Error(`${show(abs)} already exists. Pass overwrite: true to replace it, or choose another name. Nothing was written.`);
    const images = new Map();
    for (const ip of new Set([...spec.blocks ?? [], ...spec.slides ?? []].map((x) => x.path ?? x.image?.path).filter((p) => typeof p === 'string' && p && p !== spec.path))) {
      if (isAbsolute(ip)) throw new Error(`The picture ${ip} must be a path inside the workspace folder. Nothing was written.`);
      const src = await inside(ip);
      const info = await stat(src);
      if (!info.isFile() || info.size > OFFICE_LIMITS.imageBytes) throw new Error(`The picture ${ip} is not a file of at most ${OFFICE_LIMITS.imageBytes / 1024 / 1024} MB. Nothing was written.`);
      const bytes = await bytesOf(src);
      if (!imageInfo(bytes)) throw new Error(`The picture ${ip} is not a PNG or JPEG (judged by its first bytes). Nothing was written.`);
      images.set(ip, bytes);
    }
    let buf;
    try { buf = await buildOffice(spec, { images }); } catch (err) { throw new Error(err.message); }
    await held(abs, (f) => f.save(buf));
    return madeLine({ ...spec, path: show(abs) }, buf.length);
  }
  /** One new QR code picture. The same way in as the office files, and never over a file that is there. */
  async function make_qr(args = {}) {
    const spec = validateQr(args);
    if (isAbsolute(spec.path) || /^[a-zA-Z]:/.test(spec.path) || spec.path.split(/[\\/]/).some((p) => p === '..')) throw new Error(`${spec.path} must be a path inside the workspace folder. Nothing was written.`);
    const abs = await insideEdit(spec.path, { mustExist: false });
    if (await lstat(abs).then(() => true, () => false)) throw new Error(`${show(abs)} already exists. Choose another name. Nothing was written.`);
    const bytes = await buildQr(spec);
    await held(abs, (f) => f.save(bytes));
    return `Made ${show(abs)} (QR code, ${spec.type.toUpperCase()}). It holds exactly this text:\n${spec.text}`;
  }
  const make_word = (a) => makeOffice('make_word', a);
  const make_excel = (a) => makeOffice('make_excel', a);
  const make_powerpoint = (a) => makeOffice('make_powerpoint', a);

  async function download_file({ url, path } = {}) {
    if (!String(path ?? '').trim()) throw new Error('download_file needs a path to save to');
    const abs = await insideEdit(path, { mustExist: false });
    const got = await fetchLimited(url, { signal: typeof signal === 'function' ? signal() : signal, allowLoopback });
    await held(abs, (f) => f.save(got.bytes));
    return `Downloaded to ${show(abs)}\nSize: ${got.bytes.length} bytes\nContent type: ${got.type}\nFinal URL: ${got.url}`;
  }

  /** W6-10: write several files at once (bytes, not text) for a saved page copy: every path is checked first (inside the folder, never .git), the checkpoint is made once per file, and nothing is written if any path is refused. Not a tool the model calls. */
  async function writeFiles(entries) {
    const checked = [];
    for (const e of entries) checked.push({ abs: await insideEdit(e.path, { mustExist: false }), bytes: e.bytes });
    for (const { abs, bytes } of checked) if (isExampleEnv(abs) && !(await stat(abs).catch(() => null))) noRealKey(Buffer.alloc(0), bytes);
    for (const { abs, bytes } of checked) {
      await held(abs, (f) => f.save(bytes));
    }
    return checked.length;
  }

  /** R4: ONE new file from bytes Bunny holds (the earlier files copied into a folder the person just picked). Same checks as every write (inside the folder, never .git, the person's limits, the checkpoint), then an exclusive create: nothing is overwritten and a link at the name is refused. */
  async function writeNew(path, bytes) {
    const abs = await insideEdit(path, { mustExist: false });
    if (isExampleEnv(abs)) noRealKey(Buffer.alloc(0), Buffer.from(bytes));
    await mkdir(dirname(abs), { recursive: true });
    const parent = await lstat(dirname(abs));
    if (!parent.isDirectory() || parent.isSymbolicLink()) throw new Error('The folder is not a plain folder.');
    await beforeWrite?.(abs);
    await writeFile(abs, bytes, { flag: 'wx' });
    return { abs };
  }

  // One replacement on text already in memory. Plain split/join, so "$&" and friends in new_text stay literal.
  /** v0.1.21 L3: text copied from a read still has its line numbers. Looked up as typed first (a file may really hold "12: "); only when that fails and every line
   *  carries a number in order are they taken off, from the new text too. One line on its own is never stripped for replace_all (it would replace every such line). */
  function resolveEdit(text, old_text, new_text, replace_all) {
    let old = String(old_text ?? '');
    let neu = String(new_text ?? '');
    let stripped = false;
    if (old && !text.includes(old) && !findAnyLineEnd(text, old).length) {
      const bare = stripLineNumbers(old, { single: !replace_all });
      if (bare !== null && bare && (text.includes(bare) || findAnyLineEnd(text, bare).length)) { old = bare; stripped = true; const bareNew = stripLineNumbers(neu, { single: !replace_all }); if (bareNew !== null) neu = bareNew; }
    }
    return { old, neu, stripped };
  }

  function replaceIn(text, { old_text, new_text, replace_all = false }, path, label = 'old_text', tidied = false) {
    if (!String(old_text ?? '')) throw new Error(`${label === 'old_text' ? 'edit_file' : label} needs old_text`);
    const { old, neu, stripped } = tidied ? { old: String(old_text), neu: String(new_text ?? ''), stripped: false } : resolveEdit(text, old_text, new_text, replace_all);
    if (old === neu) throw new Error(`${label === 'old_text' ? 'edit_file: ' : `${label}: `}old_text and new_text are the same, so nothing was changed.`);
    let ranges = text.includes(old) && !(text.includes('\r\n') && old.includes('\n')) ? [] : findAnyLineEnd(text, old);
    // Replacing all of a block of lines: a repeat that differs only in spaces at line ends is a repeat too.
    if (replace_all && old.includes('\n')) {
      const near = findNear(text, old, true);
      const exact = []; for (let at = text.indexOf(old); at !== -1; at = text.indexOf(old, at + old.length)) exact.push(at);
      if (near.length > Math.max(ranges.length, exact.length) && exact.every((at) => near.some((h) => at >= h.start && at + old.length <= h.end))) ranges = near;
    }
    if (ranges.length) {
      if (ranges.length > 1 && !replace_all) throw new Error(`${label} appears ${ranges.length} times in ${path}; include more surrounding lines, or set replace_all`);
      const grown = text.length + ranges.reduce((sum, r) => sum + withEndsOf(neu, text.slice(r.start, r.end)).length - (r.end - r.start), 0);
      if (grown > MAX_EDIT_BYTES) throw new Error(`That edit would make ${path} about ${Math.round(grown / 1e6)} MB, past the ${MAX_EDIT_BYTES / 1e6} MB limit. Nothing was changed.`);
      let out = ''; let from = 0;
      for (const { start, end } of ranges) { out += text.slice(from, start) + withEndsOf(neu, text.slice(start, end)); from = end; }
      return { text: out + text.slice(from), count: ranges.length, stripped };
    }
    const parts = text.split(old); // one split serves the count and the new text (two splits of a 16 MB file doubled the work)
    const count = parts.length - 1;
    if (count === 0) {
      const near = findNear(text, old);
      if (near.length === 1 || (near.length > 1 && replace_all)) {
        let out = ''; let from = 0;
        for (const { start, end } of near) { out += text.slice(from, start) + withEndsOf(neu, text.slice(start, end)); from = end; }
        if (out.length + text.length - from > MAX_EDIT_BYTES) throw new Error(`That edit would make ${path} past the ${MAX_EDIT_BYTES / 1e6} MB limit. Nothing was changed.`);
        return { text: out + text.slice(from), count: near.length, stripped };
      }
      const hint = mayQuote(path, text) ? missHint(text, old, neu) : ' Read the file again and copy the exact text.';
      throw Object.assign(new Error(`${label} was not found in ${path}${label === 'old_text' && hint ? `.${hint}` : ''}`), { hint });
    }
    if (count > 1 && !replace_all) throw new Error(`${label} appears ${count} times in ${path}; include more surrounding lines, or set replace_all`);
    if (!replace_all && text.indexOf(old, text.indexOf(old) + 1) !== -1) throw new Error(`${label} appears 2 times in ${path}, overlapping; include more surrounding lines`);
    const put = text.includes('\r\n') && !/(?<!\r)\n/.test(text) ? neu.replace(/\r?\n/g, '\r\n') : neu; // a file with only \r\n ends keeps them in new lines
    const grown = text.length + count * (put.length - old.length);
    if (grown > MAX_EDIT_BYTES) throw new Error(`That edit would make ${path} about ${Math.round(grown / 1e6)} MB, past the ${MAX_EDIT_BYTES / 1e6} MB limit. Nothing was changed.`);
    return { text: parts.join(put), count, stripped };
  }

  async function edit_file({ path, old_text, new_text, replace_all = false } = {}, ctx = {}) {
    const abs = await insideEdit(path);
    const { file, done } = await held(abs, async (f) => {
      if (f.size > MAX_EDIT_BYTES) throw new Error(TOO_BIG);
      const file = textToChange(await f.read());
      const done = replaceIn(file.text, { old_text, new_text, replace_all: replace_all === true }, path, 'old_text', ctx?.tidied === true);
      await f.save(file.bytes(done.text));
      return { file, done };
    }, { create: false });
    await noteSeen(abs);
    return `Edited ${show(abs)}${done.count > 1 ? ` (${done.count} replacements)` : ''}${done.stripped ? NUMBERS_LEFT_OUT : ''}${await syntaxNote(show(abs), file.text, done.text)}`;
  }

  async function multi_edit({ path, edits } = {}, ctx = {}) {
    if (!Array.isArray(edits) || !edits.length) throw new Error('multi_edit needs a list of edits');
    if (edits.length > 50) throw new Error('multi_edit takes at most 50 edits at a time; split it up');
    const abs = await insideEdit(path);
    return held(abs, async (f) => {
      if (f.size > MAX_EDIT_BYTES) throw new Error(TOO_BIG);
      const file = textToChange(await f.read());
      let text = file.text;
      let total = 0;
      let stripped = false;
      for (let i = 0; i < edits.length; i += 1) {
        try {
          const done = replaceIn(text, { ...edits[i], replace_all: edits[i]?.replace_all === true }, path, `edit ${i + 1}'s old_text`, ctx?.tidied === true);
          text = done.text;
          total += done.count;
          stripped ||= done.stripped;
        } catch (err) {
          throw new Error(`${err.message}. Nothing was changed: no edit was applied.${err.hint ?? ''}`);
        }
      }
      await f.save(file.bytes(text));
      await noteSeen(abs);
      return `Edited ${show(abs)} (${edits.length} edits, ${total} replacements)${stripped ? NUMBERS_LEFT_OUT : ''}${await syntaxNote(show(abs), file.text, text)}`;
    }, { create: false });
  }

  async function run_command({ command, cwd, timeout_seconds } = {}, { onProgress = null, confine = null } = {}) {
    onCommand?.(); // REWIND: this reply ran a command, so a rewind warns that what it changed is not put back
    // W6-17: the model may ask for longer than the 2 minute default, up to 10 minutes.
    const limitMs = Math.round(Math.min(MAX_COMMAND_SECONDS, Math.max(1, Number(timeout_seconds) || COMMAND_TIMEOUT_MS / 1000)) * 1000);
    // W6-8: a server or watcher (or a trailing &) would hang here until the timeout: start_process runs it in the background.
    if (looksLikeServer(String(command ?? ''))) {
      const bare = String(command ?? '').trim().replace(/\s*&$/, '').trim();
      throw new Error('run_command waits for the command to finish, and this one keeps running (a server or watcher), so it was not started here. '
        + `Call start_process with command "${bare}" instead; it starts in the background. Then browser_open the address once it is up.`);
    }
    const cmd = translateChains(String(command ?? '').trim());
    if (!cmd) throw new Error('run_command needs a command');
    if (namesProtected(cmd)) throw new Error(PROTECTED);
    const where = cwd ? await inside(cwd) : root;
    // F13: when the person turned on "Confine commands" the command is started by the low-integrity helper instead (confine.js); if that cannot be set up it is NOT run, never run unconfined here
    let launch = { file: powershellPath() ?? 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', `${POWERSHELL_PRELUDE}\n${cmd}`], env: safeEnv(NON_INTERACTIVE) };
    if (confine) {
      const w = await confine({ script: `${POWERSHELL_PRELUDE}\n${cmd}`, cwd: where, extraEnv: NON_INTERACTIVE });
      if (!w?.ok) return `[could not start: Couldn't confine this command (${w?.why ?? 'unknown'}). It was not run.]`;
      launch = { file: w.file, args: w.args, env: w.env };
    }
    return new Promise((done) => {
      const child = spawn(launch.file, launch.args,
        { cwd: where, windowsHide: true, env: launch.env }); // W29-1: PowerShell by its full path; the project folder is never searched for programs
      const outBufs = [];
      const errBufs = [];
      let size = 0;
      const keep = (into) => (d) => { if (size < 8 << 20) { into.push(d); size += d.length; } };
      child.stdout.on('data', keep(outBufs));
      child.stderr.on('data', keep(errBufs));
      // A timeout or Stop ends the whole tree: npm, node and anything they started, not just PowerShell.
      let killedFor = null;
      const killTree = (why) => {
        if (killedFor || finished) return;
        killedFor = why;
        execFile(taskkillPath() ?? 'taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
      };
      const timer = setTimeout(() => killTree('timeout'), limitMs);
      // A visible countdown: the step line shows how long it has run and how long it may.
      const startedAt = Date.now();
      const tick = onProgress && limitMs > 10_000 ? setInterval(() => onProgress(`Running… ${Math.round((Date.now() - startedAt) / 1000)} s of up to ${Math.round(limitMs / 1000)} s`), 5000) : null;
      const sig = typeof signal === 'function' ? signal() : signal;
      const onAbort = () => killTree('stopped');
      sig?.addEventListener?.('abort', onAbort, { once: true });
      let finished = false;
      const finish = (code, spawnErr) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (tick) clearInterval(tick);
        sig?.removeEventListener?.('abort', onAbort);
        const stdout = decodeText(Buffer.concat(outBufs)).trim();
        const stderr = decodeText(Buffer.concat(errBufs)).trim();
        const body = `${stdout}${stderr ? `\n[stderr]\n${stderr}` : ''}`.trim();
        let status = '';
        if (spawnErr) status = `[could not start: ${spawnErr.message}]`;
        else if (killedFor === 'timeout') status = `[stopped after ${limitMs >= 120_000 && limitMs % 60_000 === 0 ? `${limitMs / 60_000} minutes` : `${Math.round(limitMs / 1000)} seconds`}: it may be waiting for input, or it keeps running. Give it more time with timeout_seconds (up to ${MAX_COMMAND_SECONDS}), use start_process for a program that keeps running, and non-interactive flags such as --yes]`;
        else if (killedFor === 'stopped') status = '[stopped by the person]';
        else if (code) {
          status = `[exit code ${code}]`;
          // A failure that printed nothing usually sent its message to a file with > .
          if (!body) {
            status += /[^2]>\s*\S/.test(cmd)
              ? ' It printed nothing here because its output went to the file after >: read that file to see the error.'
              : ' It printed nothing: run it again without redirecting its output to see why.';
          }
        }
        // W6-7: a command written for cmd or a POSIX shell that failed here: say how PowerShell writes it.
        // Only when the error says the word is not known here: `cat missing.txt` fails because of the file, and cat works in PowerShell.
        const notKnown = /is not recognized|is not recognised|CommandNotFoundException|not recognized as the name/i.test(body);
        const hint = (spawnErr || code) && notKnown ? shellHint(command) : null;
        if (hint) status += `${status ? String.fromCharCode(10) : ''}[hint: ${hint}]`;
        // The status comes first, so it survives even when long output is cut.
        if (killedFor === 'timeout' && promptAtEnd(stdout)) { done(`${WAITING_COMMAND_ERROR}\nIt stopped at: "${promptAtEnd(stdout).slice(0, 200)}"`); return; } // v0.1.20 piece E: a command that stopped at a question
        const out = [status, clip(body, KEEP_OUTPUT)].filter(Boolean).join('\n');
        done(out || '(no output)');
      };
      child.on('error', (err) => finish(null, err));
      // Programs it started may keep the output open after it ends; do not wait for them.
      child.on('exit', (code) => setTimeout(() => finish(code), 200));
      if (sig?.aborted) onAbort();
      // Nobody can type into it: a command that waits for input ends instead of hanging.
      child.stdin?.end();
    });
  }

  async function check_environment({ path } = {}) {
    return checkEnvironment({ folder: await inside(path || '.'), root, run: envRunner });
  }

  // read_url on a file:// address: read-only, only a real path inside this folder (links out are refused by inside()).
  /** The path a file: address names, or null when it is not a valid one (for the person's read rules). */
  function fileUrlPath(url) {
    try {
      const u = new URL(String(url));
      if (u.protocol !== 'file:' || (u.host && u.host.toLowerCase() !== 'localhost')) return null; // a file address with a host names a network share
      const path = fileURLToPath(u);
      return /^[\\/]{2}/.test(path) ? null : path; // UNC and device paths are never judged by looking them up
    } catch { return null; }
  }

  async function readFileUrl(url) {
    // The same reading of the address the person's rules were checked against: an address that reading refuses is never read.
    const path = fileUrlPath(url);
    if (path === null) throw new Error('That file address is not valid, or it names another computer. read_url can only read files inside the workspace folder.');
    const abs = await inside(path).catch(() => { throw new Error('read_url can only read files inside the workspace folder.'); });
    return read_file({ path: abs }, { plain: true });
  }

  /**
   * v0.1.21 L3-b: what a write or an edit will really save, settled ONCE, before the card is shown, so the card and the file cannot differ.
   * @returns {Promise<{ args: object, note?: string }>} the arguments to show and run (run them with ctx.tidied), and a line for the model when something was left out
   */
  async function tidy(name, args = {}) {
    try {
      if (name === 'write_file') { const s = settleContent(args.content ?? '', args.path); return { args: { ...args, content: s.body }, ...(s.note ? { note: s.note } : {}) }; }
      if (name === 'edit_file') {
        const abs = await insideEdit(args.path);
        const text = await readFile(abs, 'utf8');
        const r = resolveEdit(text, args.old_text, args.new_text, args.replace_all === true);
        return r.stripped ? { args: { ...args, old_text: r.old, new_text: r.neu }, note: NUMBERS_LEFT_OUT } : { args };
      }
      if (name === 'multi_edit' && Array.isArray(args.edits)) {
        const abs = await insideEdit(args.path);
        let text = await readFile(abs, 'utf8');
        let any = false;
        const edits = [];
        for (const e of args.edits) {
          const r = resolveEdit(text, e?.old_text, e?.new_text, e?.replace_all === true);
          any ||= r.stripped;
          edits.push(r.stripped ? { ...e, old_text: r.old, new_text: r.neu } : e);
          text = replaceIn(text, { ...e, replace_all: e?.replace_all === true }, args.path, 'old_text', false).text;
        }
        return any ? { args: { ...args, edits }, note: NUMBERS_LEFT_OUT } : { args };
      }
    } catch { /* the real call reports what is wrong */ }
    return { args };
  }

  /**
   * May Bunny's tools read this path (relative to the folder)? The same checks read, list and search make, on the written path AND the real one (as inside() does): not a protected path, not one the person's read rules hide,
   * not outside the folder, and not a link or junction that leads out or into a protected path. A path that cannot be resolved counts as not readable. The harness's folder walks ask this one.
   */
  function canRead(rel) {
    try {
      const target = resolve(root, String(rel || '.'));
      if (isProtected(target)) return false;
      const r = relative(root, target);
      if (r.startsWith('..') || isAbsolute(r)) return false;
      if (hidden?.(show(target))) return false;
      const real = realpathSync(target); const realRoot = realpathSync(root);
      if (isProtected(real)) return false;
      if (real !== realRoot && !real.startsWith(realRoot + sep)) return false;
      if (isLinkedElsewhere(real)) return false;
      return !hidden?.(relative(realRoot, real).split(sep).join('/') || '.');
    } catch { return false; }
  }

  /**
   * May an error message show lines of this file? Never for one Bunny may not read or must ask before reading, nor a secrets file (by its name or what is in it). Judged on the name as written AND the name
   * the file system itself gives (native: it turns a short 8.3 name or other letters into the file's own).
   */
  function mayQuote(path, text) {
    if (!canRead(path) || holdsSecret(text)) return false;
    try {
      const target = resolve(root, path);
      const own = relative(realpathSync.native(root), realpathSync.native(target)).split(sep).join('/');
      return [show(target), own].every((rel) => !hidden?.(rel) && !askFirst?.(rel) && !isSecretPath(rel));
    } catch { return false; }
  }

  /**
   * May anything be learned about this path, even whether it is there? Not when a read rule refuses or asks about it, and not when the part of it that exists leads out of the folder or into a protected one.
   */
  function mayName(rel) {
    try {
      const target = resolve(root, String(rel || '.'));
      if (isProtected(target) || hidden?.(show(target)) || askFirst?.(show(target))) return false;
      let there = target;
      while (!existsSync(there) && there !== root && dirname(there) !== there) there = dirname(there);
      const real = realpathSync.native(there); const realRoot = realpathSync.native(root);
      if (isProtected(real) || (real !== realRoot && !real.startsWith(realRoot + sep))) return false;
      const own = relative(realRoot, real).split(sep).join('/') || '.';
      return !hidden?.(own) && !askFirst?.(own);
    } catch { return false; }
  }

  /** The write half only: the app makes the preview, shows it and passes back that same frozen list. */
  const notChanged = (skipped) => {
    const named = skipped.filter((s) => s.why !== 'may not be changed any more'); const rest = skipped.length - named.length;
    return (named.length ? `\nNot changed:\n${named.map((s) => `${s.path}: ${s.why}`).join('\n')}` : '') + (rest ? `\n${rest} more may not be changed any more.` : '');
  };
  async function replace_in_files(_args, ctx = {}) {
    if (!ctx.frozen) throw new Error('replace_in_files is not available here.');
    const { changed, skipped } = await applyReplace(ctx.frozen);
    const total = changed.reduce((n, f) => n + f.count, 0);
    const notes = await Promise.all(changed.filter((f) => f.before != null).map(async (f) => syntaxNote(f.path, f.before, await readFile(resolve(root, f.path), 'utf8').catch(() => ''))));
    return `Replaced ${total} in ${changed.length} file${changed.length === 1 ? '' : 's'}:\n${changed.map((f) => `${f.path}: ${f.count}`).join('\n')}`
      // A file that closed since the list was made is only counted: its name is not the model's to hear.
      + notChanged(skipped) + (ctx.leftOut ? `\n${ctx.leftOut} file${ctx.leftOut === 1 ? ' was' : 's were'} left out (closed to Bunny, protected, linked, too big or not UTF-8).` : '') + notTextLine(ctx.frozen.notText) + notes.join('');
  }

  const tools = { replace_in_files, list_files, read_file, search_files, find_files, check_environment, write_file, append_file, make_word, make_excel, make_powerpoint, make_qr, download_file, edit_file, multi_edit, run_command };
  /** A refusal that must come before any card and before anything shows what the file holds: its words, or null (every other fault is the tool's own to report). */
  async function refusal(name, args = {}) {
    if (!['write_file', 'edit_file', 'multi_edit', 'append_file'].includes(name)) return null;
    const named = nameRefusal(args.path, belowRoot(args.path));
    if (named) return named;
    try {
      const abs = await insideEdit(args.path, { mustExist: false });
      if ((await stat(abs)).isFile()) textToChange(await readToChange(abs));
      return null;
    } catch (err) { return [NOT_UTF8, LINKED, TOO_BIG].includes(err.message) ? err.message : null; }
  }

  return {
    root,
    has: (name) => Object.hasOwn(tools, name),
    previewReplace,
    applyReplace,
    refusal,
    // Is there a file at this path already? (A new file has no text for a read rule to guard.)
    // Not inside(): a linked file is a file too. A path outside the folder is never looked at.
    holdsFile: async (path) => { try { const at = resolve(root, String(path || '.')); const rel = relative(root, at); return !rel.startsWith('..') && !isAbsolute(rel) && (await stat(at)).isFile(); } catch { return false; } },
    // A folder inside the workspace (checked), for programs started there.
    folder: (path) => inside(path),
    readFileUrl,
    writeFiles,
    writeNew,
    fileUrlPath,
    canon,
    /** Throws when a command names a protected path: for a command this workspace does not run itself. */
    refuseCommand: (command) => { if (namesProtected(translateChains(String(command ?? '').trim()))) throw new Error(PROTECTED); },
    canRead,
    mayQuote,
    mayName,
    run: (name, args, ctx) => tools[name](args ?? {}, ctx ?? {}),
    tidy,
  };
}

/**
 * Is the server answering on the port this folder's own? Q2-21: another project's site on the same port
 * must not show as "running". Own = the page names the package or the folder.
 */
async function probeDevServer(folder, pkg, port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(800) });
    if (!(res.status > 0)) return { running: false };
    const body = (await res.text().catch(() => '')).slice(0, 200_000).toLowerCase();
    const names = [pkg.name, basename(String(folder).replace(/[\/]+$/, ''))].filter((n) => typeof n === 'string' && n.length >= 2).map((n) => n.toLowerCase().replace(/^@[^/]+\//, ''));
    const own = names.some((n) => body.includes(n));
    return own ? { running: true } : { running: false, otherSite: true };
  } catch { return { running: false }; }
}

/**
 * The dev server a folder would run, read from its package.json:
 * the first of dev / start / serve / preview, and the port it is likely to use.
 */
export async function detectDevServer(folder) {
  let pkg;
  try { pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')); } catch { return null; }
  const scripts = pkg.scripts ?? {};
  const name = ['dev', 'start', 'serve', 'preview'].find((n) => typeof scripts[n] === 'string');
  if (!name) return null;
  const script = scripts[name];
  const explicit = /(?:--port[ =]|-p\s+|PORT=)(\d{2,5})/.exec(script)?.[1];
  const guess = /\bvite\b/.test(script) ? 5173
    : /\bastro\b/.test(script) ? 4321
      : /webpack(-dev-server| serve)/.test(script) ? 8080
        : /\bng serve\b/.test(script) ? 4200
          : 3000;
  const port = Number(explicit ?? guess);
  const { running, otherSite } = await probeDevServer(folder, pkg, port);
  return { command: name === 'start' ? 'npm start' : `npm run ${name}`, script, port, running, ...(otherSite ? { otherSite: true } : {}) };
}
