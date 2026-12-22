/**
 * v0.1.20 piece C: typed limits, enforced. A plain "do not change / modify / edit / fix / touch X", "do not write code", "do not run commands" or "read-only" in the person's OWN typed message becomes a per-chat
 * limit the server enforces on every file write and on commands that write files. Security's FAIL at cde7a4af (F1, F2) is what this file answers:
 *   F1  the check runs on the path that WILL be written (workspace.canon: links and junctions resolved, ".." applied), with NTFS aliases removed segment by segment (a ":stream", trailing dots and spaces), and while
 *       a limit is on a short name (PACKAG~1.JSO) is refused, as is a path that cannot be worked out (canon null or false);
 *   F2  only messages the person typed in the window count (origin 'person'): never a schedule, a paired device, a file, a page or a tool result. Pasted text in the person's own message does count (said in the help).
 * A limit is lifted only by the person's typed lifting words, or the chip's Lift; a model call never lifts or loosens it (set_limits only tightens, and only with words the person typed).
 * It is a guard rail, not a sandbox: a program Bunny runs can still change files in ways no command text shows. The chip says so.
 */
import { namedOutputs, safeRelative } from './namedOutputs.js';

const NO_CHANGE = /\b(?:do\s*not|don'?t|dont|never|must\s*not|mustn'?t|may\s*not|not\s+allowed\s+to|no\s+need\s+to)\s+(?:go\s+and\s+|try\s+to\s+|ever\s+)?(change|modify|edit|fix|touch|rewrite|alter|overwrite|refactor|write\s+to|update)\b((?:[^.\n]|\.(?=\w)){0,80})/i;
const NO_CODE = /\b(?:do\s*not|don'?t|dont|never)\s+(?:write|create|add|generate)\s+(?:any\s+)?(?:new\s+)?code\b/i;
const NO_COMMANDS = /\b(?:do\s*not|don'?t|dont|never)\s+(?:run|execute)\s+(?:any\s+)?(?:commands?|scripts?|programs?)\b/i;
const READ_ONLY = /\bread[\s-]?only\b/i;
const LIFT = /\b(?:you\s+(?:can|may)\s+(?:now\s+)?(?:go\s+ahead\s+and\s+)?(?:change|edit|modify|fix|write|update)|go\s+ahead\s+and\s+(?:change|edit|modify|fix|update)|it'?s\s+(?:ok|okay|fine)\s+to\s+(?:change|edit|modify|fix|update)|you\s+are\s+allowed\s+to\s+(?:change|edit|modify|fix)|lift\s+(?:the|that)\s+(?:limit|rule|restriction))\b/i;
const BROAD = /\b(?:any|all|the|my|our|this|that|these)?\s*(?:source(?:\s+code)?|code|files?|anything|everything|the\s+app|app|project|repo(?:sitory)?|folder|program|sources|codebase|implementation)\b/i;
const FILE_TOKEN = /[\w@.\-\\/]*[\\/][\w@.\-\\/]*|[\w@\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|php|css|html|yml|yaml|toml|env|cfg|ini|txt|csv|sql|rb|go|rs|java|cs)\b/gi;
export const CODE_EXT = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'php', 'rb', 'go', 'rs', 'java', 'cs', 'c', 'h', 'cpp', 'hpp', 'kt', 'swift', 'sh', 'ps1', 'bat', 'cmd', 'vue', 'svelte', 'sql', 'html', 'css', 'scss', 'lua', 'pl', 'r', 'dart']);

const clean = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const mergeOutputs = (a, b) => ({ folders: [...new Set([...a.folders, ...b.folders])].slice(0, 12), files: [...new Set([...a.files, ...b.files])].slice(0, 12) });
const emptyOutputs = () => ({ folders: [], files: [] });

/**
 * Fold the person's typed messages (oldest first) into a rule, starting from `rule` (null, or the rule kept on the session record).
 * @returns {null | { broad: boolean, protect: string[], outputs: { folders: string[], files: string[] }, quote: string, noCode: boolean, noCommands: boolean }}
 */
export function foldRule(rule, typed) {
  let r = rule ? structuredClone(rule) : null;
  for (const raw of Array.isArray(typed) ? typed : []) {
    const text = String(raw ?? '');
    if (LIFT.test(text) && !NO_CHANGE.test(text)) { r = null; continue; }
    const m = NO_CHANGE.exec(text); const code = NO_CODE.exec(text); const ro = READ_ONLY.exec(text); const nc = NO_COMMANDS.exec(text);
    if (!m && !code && !ro && !nc) { if (r) r.outputs = mergeOutputs(r.outputs, namedOutputs(text)); continue; }
    const object = m ? m[2] : '';
    const protect = [...object.matchAll(FILE_TOKEN)].map((t) => safeRelative(t[0])).filter(Boolean);
    const broad = Boolean(code || ro || (m && (BROAD.test(object) || !object.trim())));
    const noCommands = Boolean(nc);
    if (!broad && !protect.length && !noCommands) continue; // "do not touch the colours": not something a write can be checked against
    const quote = clean((m ?? code ?? ro ?? nc)[0], 100);
    const next = { broad: Boolean(broad), protect: broad ? [] : protect.slice(0, 12), outputs: mergeOutputs(emptyOutputs(), namedOutputs(text)), quote, noCode: Boolean(code), noCommands };
    r = r ? tightenWith(r, next) : next; // a second limit only adds to the first
  }
  return r;
}
export const parseWriteRule = (typed) => foldRule(null, typed);

/** `b` added to `a`: never looser. */
function tightenWith(a, b) {
  const broad = a.broad || b.broad;
  let outputs;
  if (a.broad && b.broad) outputs = { folders: a.outputs.folders.filter((f) => b.outputs.folders.some((g) => within(f, g)) || b.outputs.files.length === 0 && b.outputs.folders.length === 0), files: a.outputs.files.filter((f) => b.outputs.files.includes(f) || b.outputs.folders.some((g) => within(f, g)) || (b.outputs.files.length === 0 && b.outputs.folders.length === 0)) };
  else outputs = a.broad ? a.outputs : b.broad ? b.outputs : mergeOutputs(a.outputs, b.outputs);
  return { broad, protect: [...new Set([...a.protect, ...b.protect])].slice(0, 12), outputs, quote: a.quote, noCode: a.noCode || b.noCode, noCommands: a.noCommands || b.noCommands };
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
  const next = { broad: false, protect: list(args?.read_only), outputs: emptyOutputs(), quote, noCode: args?.no_code === true, noCommands: args?.no_commands === true };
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
  const hint = `Next step: do not look for another way around it. ${rule.broad ? 'Write your findings to ' + (allowedList(rule) || 'the reply') + ', or ask the person to lift the limit.' : 'Leave that file as it is, or ask the person to lift the limit.'}`;
  if (canonRel === null || canonRel === false) return `${said} Where this path really lands cannot be worked out (it leaves the folder or goes through a link), so it was not written. ${hint}`;
  const real = aliasFree(canonRel); const asked = aliasFree(spelled);
  if (real.short || asked.short) return `${said} A short (8.3) file name such as PACKAG~1.JSO is refused while a limit is on, because it can name any file. Use the full name. ${hint}`;
  const p = real.path;
  if (p === '.bunny' || p.startsWith('.bunny/')) return null; // Bunny's own plan and notes (checked on the real path, so a junctioned .bunny is not this)
  const ext = (real.segs.at(-1) ?? '').split('.').slice(1).pop() ?? '';
  const listed = (list, q) => list.some((f) => { const n = aliasFree(f).path; return q === n || q.startsWith(`${n}/`); });
  if (rule.protect.length && listed(rule.protect, p)) return `${said} ${hint}`;
  if (rule.broad) {
    const ok = rule.outputs.folders.some((f) => listed([f], p)) || rule.outputs.files.some((f) => aliasFree(f).path === p);
    if (!ok) return `${said} Files may only be written in: ${allowedList(rule) || 'nowhere (no place to save was named)'}. ${hint}`;
  }
  if (rule.noCode && CODE_EXT.has(ext)) return `${said} The person said no code, so a .${ext} file is not written. ${hint}`;
  return null;
}
const allowedList = (rule) => [...rule.outputs.folders.map((f) => `${f}/`), ...rule.outputs.files].join(', ');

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
  if (/\bsed\s+(?:-[a-z]*i|--in-place)\b|\bperl\s+-[a-z]*i\b|\bgit\s+(?:checkout\s+--|(?:restore|apply|reset\s+--hard|clean|stash|merge|rebase|pull|cherry-pick|revert|am|mv|rm)\b)|\bnpm\s+(?:install|i|ci|uninstall|update|pkg)\b|\byarn\s+(?:add|install|remove)\b|\bpnpm\s+(?:add|install|remove)\b|\bpip\d?\s+install\b|\b(?:eslint|prettier|black|gofmt|rustfmt)\b[^\n;|]*\s(?:--fix|--write|-w)\b|\bcomposer\s+(?:install|update|require)\b|\b(?:\[?System\.IO\.File\]?::(?:Write|Append|Delete|Move|Copy|Create)|Set-ItemProperty)\b/i.test(text)) unknown = true;
  if (/\b(?:python\d?|node|ruby|perl|php|powershell|pwsh|bash|sh|cmd)\b[^\n]*\s(?:-c|-e|-command|\/c)\b/i.test(text)) unknown = true; // a program given as text: what it writes is not in the command
  return { targets: [...new Set(targets)].slice(0, 20), unknown };
}

/** The refusal for a command under a limit, or null. `canonOf` resolves a target path to what workspace.canon would return (async). */
export async function commandRefusal(rule, command, canonOf) {
  if (!rule) return null;
  const said = `ERROR: the person said "${rule.quote}" (rule from their message, kept for this chat).`;
  if (rule.noCommands) return `${said} The person said no commands, so nothing was run. Next step: tell the person what you would have run, or ask them to lift the limit.`;
  const w = commandWrites(command);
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
  const what = rule.broad ? `Bunny writes files only in ${where || 'nowhere'}` : rule.protect.length ? `Bunny will not write ${rule.protect.join(', ')}` : 'Bunny runs no commands';
  const extra = `${rule.noCode ? '; no code files' : ''}${rule.noCommands && (rule.broad || rule.protect.length) ? '; no commands' : ''}`;
  return `Limit from your message ("${rule.quote}"): ${what}${extra} in this chat. Covered: Bunny's file tools and commands whose text shows a file being written. Not covered: what a program it runs does inside. Say "you can edit the code now" to lift it.`;
}
