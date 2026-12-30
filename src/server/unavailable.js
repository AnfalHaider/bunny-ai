/**
 * Models a provider offers but cannot actually serve.
 *
 * Some providers publish a whole catalogue and let each account use a subset:
 * Nvidia lists every model it has ever hosted, and answers "not found for
 * account" for the ones your key cannot reach. Remembering that keeps the
 * picker honest instead of offering a model that will only fail.
 */

import { readFile, writeFile } from 'node:fs/promises';

const MAX_PER_PROVIDER = 400;

export function createUnavailableStore({ file }) {
  let byProvider = {};
  let loaded = false;

  async function load() {
    if (loaded) return byProvider;
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (parsed && typeof parsed === 'object') byProvider = parsed;
    } catch {
      byProvider = {};
    }
    loaded = true;
    return byProvider;
  }

  async function persist() {
    await writeFile(file, JSON.stringify(byProvider, null, 2), 'utf8');
  }

  /** Remember that a model cannot be served. */
  async function mark(providerId, model, reason) {
    if (!providerId || !model) return null;
    await load();
    const rows = byProvider[providerId] ?? {};
    rows[model] = { reason: String(reason ?? '').slice(0, 300), at: new Date().toISOString() };
    const entries = Object.entries(rows).slice(-MAX_PER_PROVIDER);
    byProvider[providerId] = Object.fromEntries(entries);
    await persist();
    return rows[model];
  }

  async function forProvider(providerId) {
    await load();
    return byProvider[providerId] ?? {};
  }

  /** Forget one model, so a fixed account can use it again. */
  async function clear(providerId, model) {
    await load();
    const rows = byProvider[providerId];
    if (!rows?.[model]) return false;
    delete rows[model];
    await persist();
    return true;
  }

  async function all() {
    await load();
    return byProvider;
  }

  // W6-5: a provider that said "too many requests" or "free usage limit reached" is left alone for a while, across messages.
  // A provider-wide refusal (usage limit spent) rests every model of it; a busy model rests alone (key "provider::model").
  const cooling = new Map();
  /** Leave a provider (or one model of it) alone for `ms`; returns the time it is free again (ms since 1970). */
  const keyRests = new Map(); // provider -> when its rest for a rejected key (401/403) ends; kept apart from the credit/limit rest so a new key ends only this one
  function cool(providerId, ms, model = null, reason = null) {
    if (!providerId || !(ms > 0)) return 0;
    const key = model ? `${providerId}::${model}` : providerId;
    const map = reason === 'key' && !model ? keyRests : cooling;
    const until = Math.max(map.get(key) ?? 0, Date.now() + ms);
    map.set(key, until);
    return until;
  }
  /** When the provider (or this model of it) is free again, or 0 when it is not cooling. */
  function coolingUntil(providerId, model = null) {
    let latest = 0;
    for (const key of model ? [providerId, `${providerId}::${model}`] : [providerId]) {
      const until = cooling.get(key) ?? 0;
      if (until <= Date.now()) cooling.delete(key); else latest = Math.max(latest, until);
    }
    const keyUntil = keyRests.get(providerId) ?? 0;
    if (keyUntil <= Date.now()) keyRests.delete(providerId); else latest = Math.max(latest, keyUntil);
    return latest;
  }

  /** A key was saved or replaced (or a sign-in done): the rest that came from the OLD key's rejection ends. A rest for credits or a usage limit is not touched. */
  function clearKeyRest(providerId) {
    return keyRests.delete(providerId);
  }

  return { mark, forProvider, clear, all, cool, coolingUntil, clearKeyRest };
}

/**
 * How many tokens the balance covers, when the provider says.
 *
 * OpenRouter answers "you requested up to 4096 tokens, but can only afford
 * 1599". Asking for 1599 works, so the number is worth using.
 */
export function affordableTokens(message) {
  const text = String(message ?? '');
  const match = text.match(/can only afford\s+(\d[\d,]*)/i);
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * RT3: a 402 that says "lower max_tokens" without a number ("This request's maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size"):
 * one retry with a quarter of the room (never under 512) is worth a try before the model is given up on. Null when the text does not ask for it, or there is nothing smaller to ask for.
 */
export function smallerTokens(message, maxTokens) {
  const text = String(message ?? '');
  if (!outOfCredits(text) || affordableTokens(text) || !/(lower|reduce|decrease|smaller)\s+(your\s+|the\s+)?max[_ ]?(output[_ ])?tokens/i.test(text)) return null;
  const smaller = Math.max(512, Math.floor(Number(maxTokens) / 4));
  return Number.isFinite(smaller) && smaller < maxTokens ? smaller : null;
}

/**
 * Is this the "the model is being prepared for your account" case?
 *
 * Nvidia answers 404 "Not found for account" the first time a model is used,
 * and serves it on a later call. It is worth one retry, not a mark of shame.
 */
export function notProvisioned(message) {
  return String(message ?? '').toLowerCase().includes('not found for account');
}

/**
 * Does this failure mean the model itself is the problem?
 *
 * The wording differs per provider, so the shapes that matter are matched:
 * "not found for account", "end of life", "no longer available", "model is
 * unavailable", "does not exist".
 */
export function modelSpecificFailure(message) {
  const text = String(message ?? '').toLowerCase();
  if (!text) return null;
  const shapes = [
    'not found for account',
    'has reached its end of life',
    'no longer available',
    'model is unavailable',
    'model not found',
    'does not exist',
    'model_deprecated',
    'has been retired', 'has been deprecated', 'has been decommissioned', 'has been removed', 'has been shut down', 'is deprecated', 'is retired', // LT-2: a removed model says so in many words
  ];
  return shapes.find((shape) => text.includes(shape)) ?? null;
}

/** The HTTP status the provider answered with, from the words chat.js writes ("The provider answered 502: ..."); 0 when the message is not one. */
export function httpStatusOf(message) {
  const m = /(?:^|\n)The provider answered (\d{3})\b/.exec(String(message ?? ''));
  return m ? Number(m[1]) : 0;
}

/** LT-2: the provider says the text is longer than the model's window ("maximum context length is N tokens", "prompt is too long", "context window"). */
export function tooLongForModel(message) {
  const text = String(message ?? '');
  if (NOT_A_SIZE.test(text) || httpStatusOf(text) === 429) return false; // a throttle or an output limit, whatever words it uses
  return /maximum context length|context length|context window|context_length_exceeded|prompt is too long|input is too long|too many tokens|reduce the length|exceeds the (model's )?(maximum|limit)/i.test(text)
    || MORE_TOO_LONG.some((pattern) => pattern.test(text));
}

// Wordings and exclusions adapted from OpenCode, packages/ai/src/provider-error.ts (commit 0bca64a). MIT, Copyright (c) 2025 opencode.
const NOT_A_SIZE = /too many requests|too many tokens(?: per day)?, please wait|max[_ ]tokens must be less than|context window size must be/i;
const MORE_TOO_LONG = [
  /too large for the model'?s configured input limit/i,
  /(?:input tokens(?:\s*\([\d,]+\))?|which) exceeds? the model'?s? context limit/i,
  /\bmodel context limit(?:\s+[\d,]+\s+tokens?)?\s+exceeded\b/i,
  /number of input tokens exceeds maximum length/i,
  /tokens in request more than max tokens allowed/i,
  /maximum prompt length is \d+/i,
  /requested input length \d+ exceeds maximum input length/i,
  /exceeds (?:the )?maximum allowed input length of [\d,]+ tokens?/i,
  /exceeds the available context size/i,
  /`inputs` tokens \+ `max_new_tokens` must be <= \d+/i,
  /exceeded model token limit/i,
  /prompt (?:too long|exceeds max length|超长)/i,
  /model_context_window_exceeded/i,
  /range of input length should be/i,
  /^(?![\s\S]*(?:daily|per[\s_-]?(?:day|minute)))[\s\S]*token limit exceeded/i, // a daily or per-minute allowance is not this chat's size
  /context[-_ ]window[-_ ]overflow/i,
  /too large for (?:the )?model(?:'s)? context/i,
];

/** LT-2: the provider says the account cannot pay for this: HTTP 402, "payment required", "insufficient credits/balance", "exceeds your available credits" (OpenRouter-style), "add credits". */
export function outOfCredits(message) {
  const text = String(message ?? '');
  if (!PASSING_LIMIT.test(text) && QUOTA_SPENT.some((pattern) => pattern.test(text))) return true;
  return /\b402\b|payment required|insufficient (credits?|funds|balance|quota)|(out of|no|not enough|run out of|ran out of) credits|available credits|exceeds your (available )?(credits|balance)|(add|requires?|need) (more )?credits|billing (limit|hard limit)/i.test(text);
}

// Adapted from DeepSeek Harness, packages/llm/llm/src/error.ts isQuotaExceededError (commit c66d095). MIT, Copyright (c) 2026 DeepSeek. "Usage limit" is left to the rate-limit rest below.
const QUOTA_SPENT = [
  /\binsufficient[\s_-]+(?:quota|balance|credits?)\b/i,
  /\bquota[\s_-]+(?:exceeded|exhausted|reached)\b/i,
  /\bexceed(?:ed|s)?[\s_-]+(?:(?:your|the)[\s_-]+)?(?:current[\s_-]+)?quota\b/i,
  /\b(?:balance|credits?)[\s_-]+(?:exhausted|depleted)\b/i,
  /\bout[\s_-]+of[\s_-]+(?:credits?|budget)\b/i,
];
/** Words of a limit that lifts by itself: some providers call a per-minute throttle a quota. */
const PASSING_LIMIT = /per[\s_-]?(?:minute|second)|rate[\s_-]?limits?|retry (?:in|after) \d|please wait/i;

/**
 * Sort a failed reply into who is at fault, so the page knows what to do next (T-3):
 *   model    this model did not work: try the next one          (timeout, rate-limit, unavailable, empty, refused)
 *   provider the whole provider is the problem: try another one (unreachable, key)
 *   other    not the model's fault (speech, no model chosen...): another model would not help
 */
export function failureKind(err, unavailable = false) {
  const code = err?.code ?? '';
  const message = String(err?.message ?? '');
  if (code === 'chat.stalled') return { scope: 'model', reason: 'timeout' };
  if (code === 'chat.unreachable') return { scope: 'provider', reason: 'unreachable' };
  if (code === 'chat.unauthorized') return { scope: 'provider', reason: 'key' };
  if (code === 'chat.empty') return { scope: 'model', reason: 'empty' };
  if (code === 'chat.refused') return { scope: 'model', reason: 'refused' };
  if (unavailable) return { scope: 'model', reason: 'unavailable' };
  if (tooLongForModel(message)) return { scope: 'model', reason: 'context' }; // LT-2: this model's window is smaller than the chat: the next model must have a bigger one
  if (outOfCredits(message)) return { scope: 'model', reason: 'credits' }; // LT-2: a 402 or "not enough credits" is a billing answer: the next model, not a dead chat
  if (/\b429\b|rate.?limit|overload|too many requests|busy|capacity|usage limit|quota/i.test(message)) return { scope: 'model', reason: 'rate-limit' };
  if (httpStatusOf(message) >= 500) return { scope: 'model', reason: 'unavailable' };
  if (/^(speech\.|model\.notSelected|provider\.notConnected|request\.)/.test(code)) return { scope: 'other', reason: 'other' };
  return { scope: 'model', reason: 'unavailable' };
}

/**
 * How long to leave a provider alone after it refused for rate or usage reasons (W6-5).
 * "Free usage limit reached" means the allowance is spent: an hour. A plain 429 or "busy" is a short breather.
 */
export function cooldownFor(message) {
  const text = String(message ?? '');
  if (tooLongForModel(text)) return 0; // about this chat's size, not about the model: it is fine for a shorter one
  // LT-2: "this request's maximum cost exceeds your available credits" is about THIS model's price (a cheaper one may work): rest that model for half an hour.
  // Credits gone altogether rest the whole provider for an hour.
  if (outOfCredits(text)) return /maximum cost|can only afford|max_tokens|prompt size|this request/i.test(text) ? 30 * 60_000 : 60 * 60_000;
  if (/free (usage|tier)|usage limit|quota|exceeded your|credits? (have )?(run|ran) out/i.test(text)) return 60 * 60_000;
  // LT-2: a model that answered 404 (gone, or not for this account) rests ten minutes; 408 and 5xx three, so Auto does not ask a down model first on every message
  const status = httpStatusOf(text); // the provider's own status, read from "The provider answered N", never a number that happens to be in a model name ("model-503b", "qwen-500")
  if (status === 404 && !notProvisioned(text)) return 10 * 60_000; // ("not found for account" is a first-use wait, handled elsewhere)
  if (status === 408 || (status >= 500 && status <= 599)) return 3 * 60_000;
  if (/\b429\b|rate.?limit|too many requests|overload|capacity|busy/i.test(text)) return 2 * 60_000;
  return 0;
}
