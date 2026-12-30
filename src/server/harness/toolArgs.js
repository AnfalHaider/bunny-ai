/**
 * Piece A (v0.1.20): one argument check for every tool, connectors included, before any card, log line, judge or gate.
 *  - what a small model sends is repaired where the meaning is plain: an empty string is {}; "12" is 12; "true" is true; a single item is a one-item array; an enum written in other letters is the enum.
 *  - what cannot be repaired is returned to the model as `ERROR: <tool> needs "<arg>" (<description>). Example: {...}`: nothing runs and no card is shown.
 * It never loosens anything: a value is only coerced to the type the tool's own schema asks for, extra arguments are left alone, and a check that fails gives no tool a chance to run.
 */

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

const enumHit = (value, spec) => spec.enum.find((e) => e === value) ?? spec.enum.find((e) => String(e).toLowerCase() === String(value).trim().toLowerCase());

/**
 * The same repairs inside lists of objects and objects in objects. A value that cannot be repaired stays as it was sent (the tool answers for it).
 * Adapted from OpenCode (packages/core/src/plugin/tool-input-repair.ts, commit 0bca64a), MIT, Copyright (c) 2025 opencode.
 */
function inside(value, schema, depth = 0) {
  if (depth > 6) return value;
  if (Array.isArray(value)) return isObject(schema?.items) ? value.map((item) => repaired(item, schema.items, depth + 1)) : value;
  if (!isObject(value) || !isObject(schema?.properties)) return value;
  const out = { ...value };
  for (const [key, spec] of Object.entries(schema.properties)) if (Object.hasOwn(out, key)) out[key] = repaired(out[key], spec, depth + 1);
  return out;
}
function repaired(value, spec, depth) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(spec?.enum) && spec.enum.length) return enumHit(value, spec) ?? value;
  const fixed = coerce(value, spec);
  return fixed === undefined ? value : inside(fixed, spec, depth);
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
export function checkArgs(name, args, def, ctx) {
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
      const hit = enumHit(value, spec);
      if (hit === undefined) return fail(`${name} argument "${arg}" must be one of: ${spec.enum.map((e) => JSON.stringify(e)).join(', ')} (you sent ${JSON.stringify(String(value).slice(0, 60))})`);
      out[arg] = hit; continue;
    }
    const fixed = coerce(value, spec);
    if (fixed === undefined) return fail(`${name} argument "${arg}" must be ${typeOf(spec) === 'integer' ? 'a whole number' : `a ${typeOf(spec)}`}${note(spec) ? ` (${note(spec)})` : ''}; you sent ${JSON.stringify(value).slice(0, 60)}`);
    out[arg] = inside(fixed, spec);
  }
  for (const arg of required) {
    if (arg === 'ref' && /^browser_/.test(name)) continue; // the browser tools refuse a call with no element number in their own words (they name browser_read), shown as "Click element ?"
    const value = out[arg];
    const empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '' && !FREE_TEXT.has(arg) && typeOf(props[arg]) === 'string');
    if (empty) return fail(`${name} needs "${arg}"${note(props[arg]) ? ` (${note(props[arg])})` : ''}`);
  }
  return { args: out };
}
