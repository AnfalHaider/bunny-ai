/**
 * v0.1.20 piece B: questions only after reading what the person named, never twice, one at a time, three at most.
 *   - ask_user is refused while a file the person's words name (or a brief at the top of the folder: idea.md, SPEC*, board.md, README*) has not been read in this chat;
 *   - a question that matches one already answered returns the answer instead of a card;
 *   - one question per call; at most three per reply.
 * The answered pairs are kept per chat in memory (they outlive a reply and a compaction), and the work record lists them from the step log.
 */
import { readdirSync } from 'node:fs';
import { findElsewhere, namedOutputs } from '../namedOutputs.js';
import { typedOutFiles } from '../capabilityHelp.js';

const MAX_PER_REPLY = 3;
const KEEP = 60;
const answeredByChat = new Map(); // chat id -> [{ q, a }]
const unsureByChat = new Map(); // chat id -> [question] the person was not sure about (or skipped)
const UNSURE = /\b(?:not sure|unsure|don'?t know|no idea|you decide|up to you|skip|whatever)\b/i;
const near = (a, b) => { const A = sig(a); const B = new Set(sig(b)); if (A.length < 3 || B.size < 3) return false; return A.filter((w) => B.has(w)).length / Math.min(A.length, B.size) >= 0.5; };
const FILE_WORD = /(?:^|[\s"'`(])([\w][\w./\\-]*\.(?:md|txt|json|csv|html|yaml|yml|toml|xml|docx|pdf|xlsx|pptx))\b/gi;
const BRIEF = /^(?:idea\.md|spec[\w.-]*|board\.md|readme(?:\.[a-z]+)?|brief\.md|requirements\.md|plan\.md)$/i;
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'would', 'you', 'your', 'are', 'was', 'any', 'one', 'what', 'which', 'how', 'should', 'could', 'like', 'want', 'does', 'did', 'have', 'has', 'can', 'will', 'not', 'but', 'use', 'about', 'there', 'their', 'them', 'they']);

const norm = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const sig = (t) => [...new Set(norm(t).split(' ').filter((w) => w.length > 2 && !STOP.has(w)))];
const same = (a, b) => {
  if (norm(a) === norm(b)) return true;
  const A = sig(a); const B = new Set(sig(b));
  if (A.length < 3 || B.size < 3) return false;
  return A.filter((w) => B.has(w)).length / Math.min(A.length, B.size) >= 0.8;
};
const base = (p) => String(p ?? '').replace(/\\/g, '/').split('/').pop().toLowerCase();
/**
 * v0.1.23 D: the same question in other words (same options, most of the question words shared) is refused with the answer already given; it does not use up one of the three questions of a reply.
 * the same question in other words has the same options. Two questions repeat each other when their words overlap by half AND they offer at least two of the same options ("iOS", "Android": "only", "app" and the like left out).
 */
const FILLER = new Set(['only', 'app', 'apps', 'support', 'version', 'versions', 'option', 'just', 'the', 'a', 'an', 'both', 'all', 'none', 'other', 'neither', 'either', 'yes', 'no']);
const optionKeys = (choices) => [...new Set((Array.isArray(choices) ? choices : []).map((c) => norm(typeof c === 'string' ? c : c?.label).split(' ').filter((w) => w && !FILLER.has(w)).join(' ')).filter((k) => k.length >= 2))];
/**
 * LOW review fix: two questions that share their options are NOT the same question when they differ in one content word, a number or a file name
 * ("which database should the API use for orders" / "... the tests use for orders"): that one word changes what is being asked. A real rewording changes several words.
 */
const numbersAndFiles = (t) => [...String(t ?? '').matchAll(/\b\d+(?:[.,]\d+)?\b|[\w][\w./\\-]*\.(?:md|txt|json|csv|html|yaml|yml|toml|xml|docx|pdf|xlsx|pptx)\b/gi)].map((m) => m[0].toLowerCase()).sort().join('|');
const isContent = (w) => w.length > 2 && !STOP.has(w) && !FILLER.has(w);
export function differsInSubject(a, b) {
  if (numbersAndFiles(a) !== numbersAndFiles(b)) return true;
  const x = norm(a).split(' ').filter(Boolean); const y = norm(b).split(' ').filter(Boolean);
  if (Math.abs(x.length - y.length) > 1) return false;
  let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i += 1;
  let j = 0; while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j += 1;
  const dx = x.slice(i, x.length - j); const dy = y.slice(i, y.length - j); // what is left between the shared start and the shared end
  return dx.length <= 1 && dy.length <= 1 && [...dx, ...dy].some(isContent);
}
export const sameOptions = (a, b) => { const A = optionKeys(a); const B = new Set(optionKeys(b)); return A.length >= 2 && B.size >= 2 && A.filter((k) => B.has(k)).length >= 2; };

/** Files that must be read before the person is asked anything: the ones their words name, and the briefs at the top of the folder. */
export function filesToRead(ctx) {
  const named = new Set();
  const outputs = new Set(namedOutputs((ctx.typed ?? []).join('\n')).files.map(base)); // a file the person asked for is written, not read
  for (const text of ctx.typed ?? []) for (const m of String(text).matchAll(FILE_WORD)) { const n = base(m[1]); if (!outputs.has(n) && ctx.root && findElsewhere(ctx.root, n)) named.add(n); } // only a file that is there
  for (const b of ctx.state?.briefs ?? []) named.add(base(b)); // piece A's startContext may list the briefs it found
  if (ctx.root) { try { for (const e of readdirSync(ctx.root, { withFileTypes: true })) if (e.isFile() && BRIEF.test(e.name)) named.add(e.name.toLowerCase()); } catch { /* no folder to look in */ } }
  return [...named].filter((n) => n && !/^(?:out|output)\b/.test(n));
}

const wasRead = (ctx, name) => (ctx.state?.b?.readFiles ?? []).some((p) => base(p) === name) || [...(ctx.readLog?.keys?.() ?? [])].some((p) => base(p) === name);

/** @returns {null | { error: string }} an error is returned to the model instead of showing the card */
export function askGate(ctx, args) {
  const b = (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false });
  b.asks ??= { count: 0, refusedRead: 0 };
  const question = String(args?.question ?? '');
  // 1. read first (only where there is a folder to read from; given up after three refusals so a stuck model is never trapped)
  if (ctx.root && b.asks.refusedRead < 3) {
    const unread = filesToRead(ctx).filter((n) => !wasRead(ctx, n));
    if (unread.length) { b.asks.refusedRead += 1; return { error: `ERROR: read ${unread[0]} first; ask only what it does not answer. Next step: read_file ${unread[0]}${unread.length > 1 ? ` (then ${unread.slice(1, 3).join(', ')})` : ''}.` }; }
  }
  // 1b. a question that asks the person to type out a file in the folder: read_file opens pictures and documents, so it is tried first (given up after three refusals)
  if (ctx.root && (b.asks.typeOut ?? 0) < 3) {
    const todo = typedOutFiles({ question, root: ctx.root, tried: [...(b.tried ?? []), ...(b.readFiles ?? [])] });
    if (todo.length) { b.asks.typeOut = (b.asks.typeOut ?? 0) + 1; return { error: `ERROR: do not ask the person to type out ${todo[0]}: read_file opens pictures (you get the words in them) and documents in the folder. Next step: read_file ${todo[0]}, then ask only what it does not answer.` }; }
  }
  // 2. never twice
  for (const prior of answeredByChat.get(ctx.chatId) ?? []) if (same(question, prior.q)) return { error: `The person already answered: "${prior.a}". Use it.` };
  // v0.1.23 D, narrowed (review): a near-duplicate is refused ONCE per reply; asked again in changed words, it goes to the person (their answer then decides). The very same text stays refused. Only this reply remembers what was refused.
  for (const prior of answeredByChat.get(ctx.chatId) ?? []) {
    if (!(prior.keys && near(question, prior.q) && sameOptions(args?.choices, prior.keys) && !differsInSubject(question, prior.q))) continue;
    const refused = (b.asks.refusedNear ??= []); // [{ p: the answered question, t: the refused text }]
    if (refused.some((r) => r.t === norm(question))) return { error: `ERROR: you already asked this, and the person answered: "${prior.a}". Next step: use that answer, or decide it yourself and say what you assumed.` };
    if (refused.some((r) => r.p === prior.q)) continue; // this answered question was already refused once: the changed wording goes to the person
    if (refused.length < 20) refused.push({ p: prior.q, t: norm(question) });
    return { error: `ERROR: you already asked this in other words, and the person answered: "${prior.a}". Use that answer only if yours is the same question. If it is about another action or thing, ask it again and name what is different.` };
  }
  // 2b. the person was not sure about this: asking again in other words only repeats the question
  for (const prior of unsureByChat.get(ctx.chatId) ?? []) if (near(question, prior)) return { error: 'ERROR: the person already said they are not sure about this, so do not ask it again in other words. Next step: move to another topic, or decide it yourself and say what you assumed.' };
  // 3. one question per call, three per reply
  if ((question.match(/\?/g) ?? []).length > 1) return { error: 'ERROR: ask one question per call. Next step: ask the single most important one now; decide the rest yourself and say what you assumed.' };
  if (b.asks.count >= MAX_PER_REPLY) return { error: 'You have asked enough in this reply. Decide the rest yourself and say what you assumed.' };
  b.asks.count += 1;
  return null;
}

/** Called after the card resolved: q is the question as shown, a the answer ({ choices, text, skipped }). */
export function answered(ctx, q, a) {
  if (!a) return;
  const quick = [(Array.isArray(a.choices) ? a.choices : []).map(String).join(' '), String(a.text ?? '')].join(' ');
  // review: only a SHORT answer that is unsure as a whole ("not sure yet", "you decide", "skip"); a longer answer that happens to say "skip" is a real answer
  if (a.skipped || (quick.trim().split(/\s+/).filter(Boolean).length <= 6 && UNSURE.test(quick))) {
    const unsure = unsureByChat.get(ctx.chatId) ?? [];
    unsure.push(String(q?.question ?? '').slice(0, 300));
    if (!a.skipped && quick.trim()) ctx.state.askedUnsure = (ctx.state.askedUnsure ?? 0) + 1; // only a real "not sure" answer: a skipped card is no answer
    unsureByChat.set(ctx.chatId, unsure.slice(-KEEP));
    if (unsureByChat.size > 200) unsureByChat.delete(unsureByChat.keys().next().value);
    return;
  }
  const said = [(Array.isArray(a.choices) ? a.choices : []).map(String).join(', '), String(a.text ?? '').trim()].filter(Boolean).join(' | ').slice(0, 300);
  if (!said) return;
  const list = answeredByChat.get(ctx.chatId) ?? [];
  list.push({ q: String(q?.question ?? '').slice(0, 300), a: said, keys: optionKeys(q?.choices) });
  answeredByChat.set(ctx.chatId, list.slice(-KEEP));
  if (answeredByChat.size > 200) answeredByChat.delete(answeredByChat.keys().next().value);
  (ctx.state.asked ??= []).push({ q: String(q?.question ?? '').slice(0, 300), a: said });
}

/** For the work record: the question/answer pairs this chat already has (from memory). */
export const answeredFor = (chatId) => answeredByChat.get(chatId) ?? [];
export const forgetAnswers = (chatId) => { answeredByChat.delete(chatId); unsureByChat.delete(chatId); };
