/**
 * Piece A (v0.1.20): one argument check for every tool, connectors included, before any card, log line, judge or gate.
 *  - what a small model sends is repaired where the meaning is plain: an empty string is {}; "12" is 12; "true" is true; a single item is a one-item array; an enum written in other letters is the enum.
 *  - what cannot be repaired is returned to the model as `ERROR: <tool> needs "<arg>" (<description>). Example: {...}`: nothing runs and no card is shown.
 * It never loosens anything: a value is only coerced to the type the tool's own schema asks for, extra arguments are left alone, and a check that fails gives no tool a chance to run.
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';

const failures = new Map(); // chat id -> argument checks failed in that chat (kept for the small-model profile in toolSet.js)
const ctxOf = new WeakMap(); // an offered definition -> the reply it was offered in
const MAX_CHATS = 200;
const FREE_TEXT = new Set(['content', 'text', 'new_text', 'new_string', 'old_string', 'value', 'replacement', 'body', 'code', 'message']); // an empty string can be right for these

/** Remember which reply a definition was offered in (the definition is the copy toolSet.js made). */
export function registerCtx(def, ctx) { ctxOf.set(def, ctx); return def; }
/** How many argument checks have failed in this chat. */
export const argFailures = (chatId) => failures.get(chatId) ?? 0;
/** Test hook. */
export const resetArgFailures = () => failures.clear();
function noteFailure(def) {
  const id = ctxOf.get(def)?.chatId;
  if (!id) return;
  const count = (failures.get(id) ?? 0) + 1;
  failures.delete(id); failures.set(id, count); // newest last
  while (failures.size > MAX_CHATS) failures.delete(failures.keys().next().value);
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const typeOf = (schema) => (Array.isArray(schema?.type) ? schema.type.find((t) => t !== 'null') : schema?.type);

/** The value written as the schema's type asks, or undefined when it cannot be (the schema's own type, never a guess). */
function coerce(value, schema) {
  const type = typeOf(schema);
  if (!type || value === undefined || value === null) return value;
  switch (type) {
    case 'integer': case 'number': {
      if (typeof value === 'number') return type === 'integer' && !Number.isInteger(value) ? undefined : value;
      if (typeof value === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(value)) { const n = Number(value); return type === 'integer' && !Number.isInteger(n) ? undefined : n; }
      return undefined;
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string') { const t = value.trim().toLowerCase(); if (['true', 'yes', '1'].includes(t)) return true; if (['false', 'no', '0'].includes(t)) return false; }
      if (value === 1) return true; if (value === 0) return false;
      return undefined;
    }
    case 'string': return typeof value === 'string' ? value : (typeof value === 'number' || typeof value === 'boolean' ? String(value) : (isObject(value) || Array.isArray(value) ? JSON.stringify(value, null, 2) : undefined)); // a JSON file's content sent as an object is its JSON text
    case 'array': {
      let list = value;
      if (typeof value === 'string') { const t = value.trim(); if (t.startsWith('[')) { try { list = JSON.parse(t); } catch { list = [value]; } } else list = [value]; }
      else if (!Array.isArray(value)) list = [value];
      if (!Array.isArray(list)) return undefined;
      if (!schema.items || !typeOf(schema.items) || ['object', 'array'].includes(typeOf(schema.items))) return list;
      const items = list.map((item) => coerce(item, schema.items));
      return items.some((x) => x === undefined) ? undefined : items;
    }
    case 'object': {
      if (isObject(value)) return value;
      if (typeof value === 'string') { try { const parsed = JSON.parse(value); return isObject(parsed) ? parsed : undefined; } catch { return undefined; } }
      return undefined;
    }
    default: return value;
  }
}

const sampleFor = (name, schema) => {
  if (Array.isArray(schema?.enum) && schema.enum.length) return schema.enum[0];
  switch (typeOf(schema)) {
    case 'integer': case 'number': return 1;
    case 'boolean': return true;
    case 'array': return [];
    case 'object': return {};
    default: return `<${name}>`;
  }
};
/** An example call built from the schema: the required arguments, each with a sample value. */
function exampleOf(props, required) {
  const out = {};
  for (const name of required) out[name] = sampleFor(name, props[name]);
  return JSON.stringify(out);
}
const note = (schema) => String(schema?.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);

/**
 * @param {string} name the tool @param {object} args the parsed arguments @param {object|undefined} def the tool's definition as it was offered
 * @returns {{ args: object } | { error: string }}
 */
const WRITES_A_FILE = new Set(['write_file', 'create_file', 'append_file']);
const RULES_NAME = /^(?:project-?|team-?|my-?)?(?:rules|instructions|conventions|guidelines)(?:\.(?:txt|md|markdown))?$/i;
const SAYS_RULES = /\b(?:rules|instructions|conventions|guidelines)\b/i;
/** Bunny loads a folder's rules from AGENTS.md: a file with another name (rules.txt) is never read back. Unless the person named that file themselves, the write goes to AGENTS.md. */
function rulesFileGuard(name, args, ctx) {
  if (!WRITES_A_FILE.has(name) || !ctx || typeof args?.path !== 'string') return null;
  const base = args.path.replace(/\\/g, '/').split('/').pop();
  if (!RULES_NAME.test(base)) return null;
  const typed = (ctx.typed ?? []).join('\n');
  if (!SAYS_RULES.test(typed) || typed.toLowerCase().includes(base.toLowerCase())) return null;
  let existing = false;
  try { existing = Boolean(ctx.root) && statSync(join(ctx.root, 'AGENTS.md')).isFile(); } catch { /* none yet */ }
  return { error: `ERROR: Bunny loads a folder's rules from AGENTS.md, so ${base} would never be read. Next step: ${existing ? 'edit the existing AGENTS.md (read it first, add the rules, keep what is there)' : 'write them in AGENTS.md at the top of the folder'}.` };
}

export function checkArgs(name, args, def, ctx) {
  const ruled = rulesFileGuard(name, args, ctx);
  if (ruled) return ruled;
  const schema = def?.function?.parameters;
  if (!schema || typeof schema !== 'object') return { args };
  const props = isObject(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required.filter((r) => typeof r === 'string') : [];
  const fail = (message) => { noteFailure(def); return { error: `ERROR: ${message}. Example: ${exampleOf(props, required)}` }; };
  let input = args;
  if (input === '' || input === null || input === undefined) input = {};
  if (!isObject(input)) return fail(`${name} needs its arguments as one object`);
  const out = { ...input };
  for (const [arg, spec] of Object.entries(props)) {
    if (!Object.hasOwn(out, arg)) continue;
    let value = out[arg];
    if (value === null || value === undefined) { delete out[arg]; continue; }
    if (Array.isArray(spec?.enum) && spec.enum.length) {
      const hit = spec.enum.find((e) => e === value) ?? spec.enum.find((e) => String(e).toLowerCase() === String(value).trim().toLowerCase());
      if (hit === undefined) return fail(`${name} argument "${arg}" must be one of: ${spec.enum.map((e) => JSON.stringify(e)).join(', ')} (you sent ${JSON.stringify(String(value).slice(0, 60))})`);
      out[arg] = hit; continue;
    }
    const fixed = coerce(value, spec);
    if (fixed === undefined) return fail(`${name} argument "${arg}" must be ${typeOf(spec) === 'integer' ? 'a whole number' : `a ${typeOf(spec)}`}${note(spec) ? ` (${note(spec)})` : ''}; you sent ${JSON.stringify(value).slice(0, 60)}`);
    out[arg] = fixed;
  }
  for (const arg of required) {
    if (arg === 'ref' && /^browser_/.test(name)) continue; // the browser tools refuse a call with no element number in their own words (they name browser_read), shown as "Click element ?"
    const value = out[arg];
    const empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '' && !FREE_TEXT.has(arg) && typeOf(props[arg]) === 'string');
    if (empty) return fail(`${name} needs "${arg}"${note(props[arg]) ? ` (${note(props[arg])})` : ''}`);
  }
  return { args: out };
}
