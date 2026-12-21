/**
 * v0.1.20 (live test 02, the QA role): "Do not change any source code. Save your report in out/qa-report.md." and Bunny edited app/src/price.js to make the tests pass.
 * A plain "do not change / modify / edit / fix / touch X" or "do not write code" in the person's OWN typed message becomes a per-chat write limit that the server enforces on file writes:
 *   - about the work as a whole (code, source, files, anything, the app, the project): writes are allowed only to the folders and files the person's words name as outputs (out/..., report.md);
 *   - about named files (package.json, src/price.js): those paths are refused, everything else is as before.
 * A later message that lifts it ("you can edit the code now") ends it. Only the person's typed words count: never a file, a page or a tool result.
 * It limits Bunny's file tools. A command run in the terminal is not read by this (the help says so); commands stay under the usual permission cards.
 */
import { namedOutputs, safeRelative } from './namedOutputs.js';

const NO_CHANGE = /\b(?:do\s*not|don'?t|dont|never|must\s*not|mustn'?t|may\s*not|not\s+allowed\s+to|no\s+need\s+to)\s+(?:go\s+and\s+|try\s+to\s+|ever\s+)?(change|modify|edit|fix|touch|rewrite|alter|overwrite|refactor|write\s+to|update)\b((?:[^.\n]|\.(?=\w)){0,80})/i;
const NO_CODE = /\b(?:do\s*not|don'?t|dont|never)\s+(?:write|create|add|generate)\s+(?:any\s+)?(?:new\s+)?code\b/i;
const READ_ONLY = /\bread[\s-]?only\b/i;
const LIFT = /\b(?:you\s+(?:can|may)\s+(?:now\s+)?(?:go\s+ahead\s+and\s+)?(?:change|edit|modify|fix|write|update)|go\s+ahead\s+and\s+(?:change|edit|modify|fix|update)|it'?s\s+(?:ok|okay|fine)\s+to\s+(?:change|edit|modify|fix|update)|you\s+are\s+allowed\s+to\s+(?:change|edit|modify|fix))\b/i;
const BROAD = /\b(?:any|all|the|my|our|this|that|these)?\s*(?:source(?:\s+code)?|code|files?|anything|everything|the\s+app|app|project|repo(?:sitory)?|folder|program|sources|codebase|implementation)\b/i;
const FILE_TOKEN = /[\w@.\-\\/]*[\\/][\w@.\-\\/]*|[\w@\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|php|css|html|yml|yaml|toml|env|cfg|ini|txt|csv|sql|rb|go|rs|java|cs)\b/gi;

const clean = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** @param {string[]} typed the person's own typed messages of this chat, oldest first @returns {null | { broad: boolean, protect: string[], outputs: { folders: string[], files: string[] }, quote: string }} */
export function parseWriteRule(typed) {
  let rule = null;
  for (const raw of Array.isArray(typed) ? typed : []) {
    const text = String(raw ?? '');
    if (LIFT.test(text) && !NO_CHANGE.test(text)) { rule = null; continue; }
    const m = NO_CHANGE.exec(text);
    const code = NO_CODE.exec(text);
    const ro = READ_ONLY.exec(text);
    if (!m && !code && !ro) { if (rule) rule.outputs = mergeOutputs(rule.outputs, namedOutputs(text)); continue; }
    const object = m ? m[2] : '';
    const protect = [...object.matchAll(FILE_TOKEN)].map((t) => safeRelative(t[0])).filter(Boolean);
    const broad = Boolean(code || ro || (m && (BROAD.test(object) || !object.trim())));
    if (!broad && !protect.length) continue; // "do not touch the colours": not something a write can be checked against
    const quote = clean((m ?? code ?? ro)[0] + (m ? '' : ''), 100);
    rule = { broad, protect: broad ? [] : protect.slice(0, 12), outputs: mergeOutputs({ folders: [], files: [] }, namedOutputs(text)), quote };
  }
  return rule;
}
const mergeOutputs = (a, b) => ({ folders: [...new Set([...a.folders, ...b.folders])].slice(0, 12), files: [...new Set([...a.files, ...b.files])].slice(0, 12) });

const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();

/** The message that refuses a write to `rel` (a path relative to the work folder), or null when the rule allows it. */
export function writeRefusal(rule, rel) {
  if (!rule) return null;
  const p = norm(rel);
  if (p === '.bunny' || p.startsWith('.bunny/')) return null; // Bunny's own plan and notes
  const said = `Not done: you said "${rule.quote}" in this chat, so Bunny does not write that file.`;
  if (!rule.broad) return rule.protect.some((f) => { const q = norm(f); return p === q || p.startsWith(`${q}/`); }) ? `${said} (Say so in a new message if you want it changed.)` : null;
  const ok = rule.outputs.folders.some((f) => { const q = norm(f); return p === q || p.startsWith(`${q}/`); }) || rule.outputs.files.some((f) => norm(f) === p);
  if (ok) return null;
  const where = [...rule.outputs.folders.map((f) => `${f}/`), ...rule.outputs.files].join(', ');
  return `${said} ${where ? `Files may only be written in: ${where}.` : 'No place to save was named, so nothing may be written.'} Do not look for another way around it: tell the person what you would have changed instead.`;
}

/** The short text for the chip the person sees. */
export function ruleChip(rule) {
  if (!rule) return '';
  const where = [...rule.outputs.folders.map((f) => `${f}/`), ...rule.outputs.files].join(', ');
  return rule.broad ? `Rule from your message ("${rule.quote}"): Bunny writes files only in ${where || 'nowhere'} in this chat. Say "you can edit the code now" to lift it.` : `Rule from your message ("${rule.quote}"): Bunny will not write ${rule.protect.join(', ')} in this chat.`;
}
