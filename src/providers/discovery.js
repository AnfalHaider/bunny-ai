/**
 * Model discovery.
 *
 * Every provider worth supporting publishes a model list, but never in quite
 * the same shape. This normalises them into one record and refuses to invent
 * fields that the provider did not send.
 */

import { ConnectError } from './connections.js';
import { codeState } from './codeReady.js';

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * @typedef {{ id: string, displayName: string, ownedBy: string|null, contextLength: number|null }} Model
 */

/**
 * Turn whatever the provider sent into a stable, de-duplicated, sorted list.
 * @param {unknown} payload
 * @returns {Model[]}
 */
export function normalizeModels(payload) {
  const rows =
    Array.isArray(payload) ? payload
      : Array.isArray(payload?.data) ? payload.data
        : Array.isArray(payload?.models) ? payload.models
          : null;

  if (!rows) throw new ConnectError('discovery.malformed', 'The provider returned an unexpected model list');

  const seen = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    // Google names its models "models/gemini-..."; the chat API wants the
    // bare name.
    const raw = String(row.id ?? row.name ?? row.model ?? '').trim();
    const id = raw.replace(/^models\//, '');
    if (!id) continue;

    seen.set(id, {
      id,
      displayName: String(row.display_name ?? row.displayName ?? row.name ?? id),
      ownedBy: row.owned_by ?? row.owner ?? null,
      contextLength: numberOrNull(row.context_length ?? row.max_context_length ?? row.context_window),
      free: isFree(row, id),
      ...(codeState(id) !== 'unknown' ? { codeState: codeState(id) } : {}), // v0.1.20 F: 'ready' (passed the Code live tests) or 'notReady'; unknown models carry nothing
      // What goes in and comes out (OpenRouter publishes this); kept only when the provider says.
      ...(Array.isArray(row.architecture?.input_modalities) ? { inputModalities: row.architecture.input_modalities } : {}),
      ...(Array.isArray(row.architecture?.output_modalities) ? { outputModalities: row.architecture.output_modalities } : {}),
    });
  }

  return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * A model costs nothing when the provider prices it at zero or names it as free.
 *
 * Price shapes seen in the wild:
 *   - OpenRouter:  pricing.prompt / pricing.completion (strings such as "0")
 *   - Vercel:      pricing.input / pricing.output
 *   - OpenCode:    cost.text.input.price / cost.text.output.price
 * A row with no price information at all is not free (unknown is not free).
 * Only language models are chat models: a row whose type is anything else
 * (image, rerank, embedding, music, ...) is never a free chat model.
 *
 * Exported for tests.
 */
export function isFree(row, id) {
  if (row && typeof row === 'object' && row.type !== undefined && row.type !== 'language') return false;
  if (/(?::|-)free$/i.test(id)) return true;
  if (!row || typeof row !== 'object') return false;

  // Each shape is read only when it carries a price; the first one that does decides.
  const pricing = row.pricing;
  if (pricing && typeof pricing === 'object') {
    const legacy = ['prompt', 'completion'].filter((k) => pricing[k] !== undefined);
    if (legacy.length > 0) return legacy.every((k) => priceIsZero(pricing[k]));
    if (pricing.input !== undefined || pricing.output !== undefined) {
      return priceIsZero(pricing.input) === true && priceIsZero(pricing.output) === true;
    }
  }
  const opencode = row.cost?.text;
  if (opencode && typeof opencode === 'object') {
    const inPrice = opencode.input?.price;
    const outPrice = opencode.output?.price;
    if (inPrice !== undefined || outPrice !== undefined) {
      return priceIsZero(inPrice) === true && priceIsZero(outPrice) === true;
    }
  }
  return false;
}

/**
 * True when the price is exactly zero, false when it is a non-zero number,
 * null when there is no usable number (missing, empty string, not numeric).
 */
function priceIsZero(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n === 0;
}

function numberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Where a local server may keep its model list.
 *
 * Ollama serves /api/tags at the root and its OpenAI-compatible API under
 * /v1, so both are tried before the server is called unreachable.
 */
export function localCandidates(baseUrl) {
  const root = String(baseUrl).replace(/\/v1$/, '');
  return [`${root}/api/tags`, `${root}/v1/models`, `${baseUrl}/models`];
}

/**
 * Ask a provider which models it serves.
 *
 * A local server usually speaks its own dialect, so a local provider is asked
 * at more than one address.
 *
 * @param {{ baseUrl: string, apiKey?: string, fetchImpl?: typeof fetch, timeoutMs?: number, local?: boolean }} opts
 * @returns {Promise<Model[]>}
 */
export async function discoverModels({
  baseUrl, apiKey, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, local = false, auth = null,
}) {
  const headers = { accept: 'application/json' };
  if (apiKey) {
    headers.authorization = `Bearer ${apiKey}`;
    // Some providers keep their model list behind their own header.
    if (auth?.header) headers[auth.header] = apiKey;
    if (auth?.extra) Object.assign(headers, auth.extra);
  }

  const candidates = local ? localCandidates(baseUrl) : [`${baseUrl}/models`];
  let lastError = null;

  for (const url of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      // a request that carries the key never follows a redirect (F7)
      res = await fetchImpl(url, { headers, signal: controller.signal, ...(apiKey ? { redirect: 'manual' } : {}) });
    } catch (err) {
      clearTimeout(timer);
      lastError = err?.name === 'AbortError'
        ? new ConnectError('discovery.timeout', 'The provider did not answer in time')
        : new ConnectError('discovery.unreachable', `Could not reach ${baseUrl}`);
      continue;
    }
    clearTimeout(timer);

    if (apiKey && (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400))) throw new ConnectError('discovery.redirect', 'The provider sent us elsewhere');
    if (res.status === 401 || res.status === 403) {
      throw new ConnectError('discovery.unauthorized', 'The provider rejected that key');
    }
    if (!res.ok) {
      lastError = new ConnectError('discovery.http', `The provider answered ${res.status}`);
      continue;
    }

    let payload;
    try {
      payload = await res.json();
    } catch {
      lastError = new ConnectError('discovery.malformed', 'The provider did not return JSON');
      continue;
    }
    return normalizeModels(payload);
  }

  throw lastError ?? new ConnectError('discovery.unreachable', `Could not reach ${baseUrl}`);
}

/**
 * E1: a local server (Ollama, Jan, LM Studio, a custom address) seldom reports its context window, and a model there is usually served with a window far smaller
 * than a cloud model's. Ollama does not refuse a prompt that is too long: it silently drops the START of it, which is where Bunny's rules and tool list are.
 * So a model of a local server whose window is not known is ASSUMED small (8,192 tokens), and Ollama is asked for the real one.
 */
export const LOCAL_ASSUMED_WINDOW = 8192;
/** Ollama serves a model with its own num_ctx; when the model says none, its default is 4,096 tokens (never more than the model itself can take). */
export const OLLAMA_DEFAULT_NUM_CTX = 4096;

/**
 * Ask an Ollama server for the window one model is served with: `num_ctx` from its parameters, else the default (capped by the model's own limit).
 * Returns null when the server is not Ollama, does not answer, or says nothing usable (the caller then assumes the small window).
 * @returns {Promise<number|null>}
 */
export async function ollamaWindow({ baseUrl, model, fetchImpl = globalThis.fetch, timeoutMs = 3000 }) {
  const root = String(baseUrl).replace(/\/v1\/?$/, '').replace(/\/$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${root}/api/show`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ model }), signal: controller.signal });
    if (!res.ok) return null;
    const body = await res.json();
    const info = body && typeof body === 'object' ? body.model_info : null;
    const key = info && typeof info === 'object' ? Object.keys(info).find((k) => /\.context_length$/.test(k)) : null;
    const own = key ? numberOrNull(info[key]) : null;
    const set = /^\s*num_ctx\s+(\d+)\s*$/m.exec(typeof body?.parameters === 'string' ? body.parameters : '');
    const numCtx = set ? numberOrNull(set[1]) : null;
    if (numCtx) return own ? Math.min(numCtx, own) : numCtx;
    return own ? Math.min(own, OLLAMA_DEFAULT_NUM_CTX) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Give every model of a local server a window to work from. A window the server reported is kept (`contextLength`); otherwise Ollama is asked (a few at a time,
 * the first 40 models), and what is still unknown is ASSUMED small: `contextAssumed` (never `contextLength`, so the picker does not show a number nobody reported).
 */
export async function withLocalWindows(models, { baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 3000, limit = 40, parallel = 4 } = {}) {
  const out = models.map((m) => ({ ...m }));
  const unknown = out.filter((m) => !m.contextLength).slice(0, limit);
  let next = 0;
  const worker = async () => {
    while (next < unknown.length) {
      const m = unknown[next++];
      const real = await ollamaWindow({ baseUrl, model: m.id, fetchImpl, timeoutMs });
      if (real) { m.contextAssumed = real; m.contextReal = true; } // a real figure from Ollama, still not "reported by the list"
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, unknown.length) }, worker));
  for (const m of out) if (!m.contextLength && !m.contextAssumed) m.contextAssumed = LOCAL_ASSUMED_WINDOW;
  return out;
}
