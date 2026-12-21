/**
 * v0.1.20 piece D (HIGH): the person's Allow wins.
 *
 * The approval ledger: a click on Allow records the exact tool and its normalised arguments, plus the scope the card offered. It is the person's own consent, made with a click in Bunny's window and
 * never taken from text, so it is kept apart from everything a model, a file or a page can write: nothing here is reachable over HTTP, and nothing a reply says can add to it.
 *
 *   scope 'once'   this one call (the dispatch the card was shown for): after the click the same call is never sent to the judge again;
 *   scope 'reply'  this exact command, as often as the model repeats it, until the reply ends (commands only);
 *   scope 'chat'   this exact command, for the rest of this chat (commands only; 'always' is a saved rule elsewhere and counts here as 'chat' at most).
 * A scope is never wider than the card said, and never a wildcard: only an exact match (same tool, same arguments after the white space of a command is tidied) counts. Another command, another
 * folder or another argument is a different call and is judged or asked as before.
 *
 * `decide` is called where the judge would run (Auto, the check on): 'allow' = this exact call was allowed by the person (skip the judge); 'ask' = do not judge (the chat model is not Code-ready and no
 * checking model was chosen, so a card asks, as for a local model); null = no opinion, the usual judge. It never loosens a Deny, a rule's Ask, Plan mode or a card that the mode would show.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const COMMAND_TOOLS = new Set(['run_command', 'start_process']);
const SCOPES = new Set(['once', 'reply', 'chat', 'always']);
export const CHAT_TTL_MS = 8 * 3600_000; // a 'chat' entry is forgotten after 8 hours, whatever happens
const MAX_CHATS = 200;
const MAX_PER_CHAT = 100;
const MAX_ARG_CHARS = 8000;

/** chatId -> [{ key, tool, summary, at }]: only 'chat' scope lives past a reply. In this process's memory only; nothing is written to disk. */
const chatLedger = new Map();

// only the ends of a line and of the text are tidied: spaces inside a command stay (echo "a  b" and echo "a b" are different calls)
const squash = (s) => String(s ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).join('\n').trim();
function tidy(value, depth = 0) {
  if (typeof value === 'string') return squash(value);
  if (Array.isArray(value)) return depth > 4 ? '[]' : value.map((v) => tidy(v, depth + 1));
  if (value && typeof value === 'object') return depth > 4 ? {} : Object.fromEntries(Object.keys(value).sort().map((k) => [k, tidy(value[k], depth + 1)]));
  return value;
}
/** The key two calls share only when they are the same call. Case and every character stay (a path or a flag differing by case is a different call). */
export function callKey(name, args, root = '') {
  let text;
  try { text = JSON.stringify(tidy(args && typeof args === 'object' ? args : {})); } catch { return null; }
  if (!name || typeof name !== 'string' || text.length > MAX_ARG_CHARS) return null; // a call too long to compare is never matched
  return `${name}\u0000${String(root ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()}\u0000${text}`;
}
const summaryOf = (name, args) => {
  const main = typeof args?.command === 'string' ? args.command : JSON.stringify(tidy(args ?? {}));
  return `${name}: ${squash(main).slice(0, 200)}`;
};

const bag = (ctx) => (ctx?.state && typeof ctx.state === 'object' ? (ctx.state.approvals ??= {}) : null);
const fromDevice = (ctx) => Boolean(ctx?.remote || ctx?.device || ctx?.bunnyRemote || ctx?.bunnyDevice);

/** Called when an Allow click resolves (from Bunny's window only: a device's Allow is not the person's click at the desk). Returns whether an entry was written. */
export function recordAllow(ctx, name, args, scope = 'once') {
  const b = bag(ctx);
  if (!b || !ctx.chatId || fromDevice(ctx)) return false;
  const key = callKey(name, args, ctx.root);
  if (!key) return false;
  let kind = SCOPES.has(scope) ? scope : 'once';
  if (kind === 'always') kind = 'chat';
  if (kind !== 'once' && !COMMAND_TOOLS.has(name)) kind = 'once'; // only a command may be repeated on one click; any other call is allowed for this dispatch only
  if (kind === 'once') {
    const current = b.current;
    // the entry belongs to the dispatch the card was shown for: the same call asked again later is a new question
    if (!current || callKey(current.name, current.args, ctx.root) !== key) return false;
    (b.once ??= []).push({ key, call: current });
    return true;
  }
  if (kind === 'reply') { (b.reply ??= new Map()).set(key, { key, tool: name, summary: summaryOf(name, args), at: Date.now(), scope: 'reply' }); return true; }
  const now = Date.now();
  const list = (chatLedger.get(ctx.chatId) ?? []).filter((e) => now - e.at < CHAT_TTL_MS && e.key !== key);
  list.push({ key, tool: name, summary: summaryOf(name, args), at: now, scope: 'chat' });
  chatLedger.delete(ctx.chatId); chatLedger.set(ctx.chatId, list.slice(-MAX_PER_CHAT));
  while (chatLedger.size > MAX_CHATS) chatLedger.delete(chatLedger.keys().next().value);
  return true;
}

/** Which ledger entry (if any) covers this exact call. */
function match(ctx, name, args) {
  const b = bag(ctx);
  const key = callKey(name, args, ctx?.root);
  if (!b || !key) return null;
  if (b.current && callKey(b.current.name, b.current.args, ctx.root) === key && (b.once ?? []).some((e) => e.call === b.current && e.key === key)) return { scope: 'once' };
  if (b.reply?.has(key)) return { scope: 'reply' };
  const now = Date.now();
  if ((chatLedger.get(ctx.chatId) ?? []).some((e) => e.key === key && now - e.at < CHAT_TTL_MS)) return { scope: 'chat' };
  return null;
}

/** What the person has allowed in this chat, for the judge to read as the person's own clicks (tool and a short summary of the call; never an argument's whole text). */
export function approvalsFor(ctx) {
  const b = bag(ctx);
  const now = Date.now();
  const out = [];
  for (const e of chatLedger.get(ctx?.chatId) ?? []) if (now - e.at < CHAT_TTL_MS) out.push({ scope: 'chat', summary: e.summary });
  for (const e of b?.reply?.values() ?? []) out.push({ scope: 'reply', summary: e.summary });
  for (const e of b?.once ?? []) out.push({ scope: 'once', summary: summaryOf(e.call.name, e.call.args) });
  return out.slice(-20);
}

/** Forget a chat's entries (the chat was deleted or reset). */
export function forgetChat(chatId) { chatLedger.delete(chatId); }

// ---- Code-ready models ---------------------------------------------------------------------------------------------------------------------------------
// The list is data (src/providers/codeReady.json, written by piece H): { models: [ready], notReady: [tested and failed] }, entries as ids or { id | model, providerId? }.
// Three states, and only a known "not ready" stops the judge: in `models` = ready; in `notReady`, or a plainly small name ("nano", 1B to 8B), or Bunny's own local model = not ready;
// anything else is unknown, and an unknown model is checked as before. "Not in models" is never read as "not ready".
const SMALL_NAME = /(?:nano|tiny|micro|[^a-z0-9]([1-8](?:\.\d)?)b(?![a-z0-9]))/i;
let listCache; // undefined = not read yet; null = no usable file
const listFile = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'providers', 'codeReady.json');
/** The id both sides are compared by: lower case, no provider prefix (up to the last "/"), no ":free" or other ":tag" suffix. */
export const normModelId = (x) => String(x ?? '').trim().toLowerCase().replace(/:[^/:]*$/, '').split('/').pop();
const ids = (items) => (Array.isArray(items) ? items : []).map((e) => normModelId(typeof e === 'string' ? e : (e?.id ?? e?.model ?? ''))).filter(Boolean);
export function loadCodeReady(file = listFile) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (Array.isArray(raw)) return { models: ids(raw), notReady: [] };
    if (!raw || typeof raw !== 'object') return null;
    return { models: ids(raw.models), notReady: ids(raw.notReady) };
  } catch { return null; }
}
/** Test hook: set the list (an array = models, or { models, notReady }), null = no file, undefined = read the file again. */
export function setCodeReadyForTests(list) { listCache = Array.isArray(list) ? { models: ids(list), notReady: [] } : list && typeof list === 'object' ? { models: ids(list.models), notReady: ids(list.notReady) } : list; }
const hit = (list, m) => list.includes(m);
/** @returns {'ready' | 'notReady' | 'unknown'} */
export function codeReadyState(model, providerId, list = (listCache === undefined ? (listCache = loadCodeReady()) : listCache)) {
  const m = normModelId(model);
  const p = String(providerId ?? '').toLowerCase();
  if (!m) return 'unknown';
  if (list && hit(list.notReady, m)) return 'notReady';
  if (list && hit(list.models, m)) return 'ready';
  if (p === 'bunny-local' || SMALL_NAME.test(m)) return 'notReady';
  return 'unknown';
}
export const isCodeReady = (model, providerId, list) => codeReadyState(model, providerId, list) !== 'notReady';

/**
 * @returns {null | 'allow' | 'ask' | 'judge'} 'allow' = the person allowed exactly this call, so the judge does not look at it; 'ask' = the judge must not run (a card asks);
 *   null = no opinion, the usual judge
 */
export function decide(ctx, name, args) {
  if (!ctx || !name) return null;
  // Plan mode: no Allow lets anything run, and turning it on clears the chat's Allows for good (as 0.1.19's "Allow for this chat" does): they do not come back after it
  if (ctx.permissionMode === 'plan') { forgetChat(ctx.chatId); if (ctx.state?.approvals) { ctx.state.approvals.reply = undefined; ctx.state.approvals.once = undefined; } } else if (match(ctx, name, args)) return 'allow';
  // The judge never runs on a model that is not Code-ready, unless the person chose a checking model of their own: the chat asks instead, as it does for a local model.
  const chosen = String(ctx.settings?.autoJudgeModel ?? '');
  // (a local model already has its own card and words in the permission path, so it is left to that)
  if (!chosen && ctx.providerId !== 'bunny-local' && !isCodeReady(ctx.model, ctx.providerId)) return 'ask';
  return null;
}

/** @returns {null | string} a model id for the check, on the chat's own provider (null = the usual choice: the chat's own model, or the one the person chose in Settings) */
export function judgeModel(ctx) { void ctx; return null; }
/** What the person allowed with a click in this chat, for the judge to read: [{ scope, summary }]. */
export function approvalsFor(ctx) { void ctx; return []; }
/** A chat's Allows are forgotten (it was deleted, or Plan mode was turned on). */
export function forgetChat(chatId) { void chatId; }
