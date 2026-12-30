/**
 * Provider connection registry: validation, probing, and secret handling.
 *
 * Rules this enforces, because they are the ones that bite later:
 *  - a secret is never returned by list(); callers get a masked preview
 *  - a failed probe stores nothing, so a bad key cannot look "connected"
 *  - plain http is refused except for loopback/local providers
 *  - every provider id must exist in the catalogue
 */

import { findProvider, PROVIDERS } from './catalog.js';
import { ConnectError } from './errors.js';
import { discoverModels, localCandidates, withLocalWindows } from './discovery.js';

export { ConnectError, defaultProbe };

/** @typedef {'disconnected'|'connecting'|'connected'|'error'} Status */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);

/** @param {string} value */
export function maskSecret(value) {
  if (!value) return '';
  const tail = value.slice(-4);
  const dash = value.indexOf('-');
  const prefix = dash > 0 && dash <= 10 ? value.slice(0, dash + 1) : '';
  return `${prefix}…${tail}`;
}

/**
 * @param {string} raw
 * @param {{ allowHttp?: boolean, field?: string }} [opts]
 */
export function parseBaseUrl(raw, opts = {}) {
  const field = opts.field ?? 'baseUrl';
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new ConnectError('baseUrl.invalid', 'Enter a full URL, for example https://api.example.com/v1', field);
  }
  if (url.protocol === 'http:' && !opts.allowHttp && !LOOPBACK.has(url.hostname)) {
    throw new ConnectError('baseUrl.insecure', 'Use https, or keep the server on this machine', field);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConnectError('baseUrl.scheme', 'Only http and https URLs are supported', field);
  }
  return url.toString().replace(/\/+$/, '');
}

/**
 * Validate one provider's form input into a storable config.
 * Pure: no network, no storage.
 */
export function validateInput(provider, input = {}) {
  // LOCAL-MODELS LM-1: Bunny local takes no address and no key from anyone: a page or a device cannot point it somewhere else
  if (provider.kind === 'managed') {
    if (input && (Object.hasOwn(input, 'baseUrl') || Object.hasOwn(input, 'apiKey'))) throw new ConnectError('provider.managed', 'Bunny local needs no address or key. Bunny sets it up itself.', 'baseUrl');
    return { baseUrl: '' };
  }
  if (provider.kind === 'oauth') {
    // A sign-in provider takes no typed secret: the token arrives from the
    // device flow, not from the form.
    return { baseUrl: provider.oauth?.baseUrl ?? provider.defaultBaseUrl ?? '' };
  }

  /** @type {{ baseUrl: string, apiKey?: string }} */
  const config = { baseUrl: '' };

  if (provider.kind === 'local') {
    const raw = String(input.baseUrl ?? provider.defaultBaseUrl ?? '').trim();
    if (!raw) throw new ConnectError('baseUrl.required', 'Server URL is required', 'baseUrl');
    config.baseUrl = parseBaseUrl(raw, { allowHttp: true });
    return config;
  }

  // apiKey providers
  const key = String(input.apiKey ?? '').trim();
  if (!key) throw new ConnectError('apiKey.required', 'API key is required', 'apiKey');
  if (key.length < 8) throw new ConnectError('apiKey.short', 'That key looks too short', 'apiKey');
  if (/\s/.test(key)) throw new ConnectError('apiKey.whitespace', 'Remove spaces or line breaks from the key', 'apiKey');
  config.apiKey = key;

  const rawUrl = String(input.baseUrl ?? provider.defaultBaseUrl ?? '').trim();
  if (!rawUrl) throw new ConnectError('baseUrl.required', 'Base URL is required', 'baseUrl');
  config.baseUrl = parseBaseUrl(rawUrl);
  return config;
}

/**
 * Default probe.
 *
 * A 200 on /models does not prove the key is good: some providers publish their
 * model list publicly (Nvidia does), so a bad key looks identical to a good one.
 * So: ask anonymously first. If the endpoint demands auth, test the key against
 * it. If it answers anyone, the connection is real but the key stays unverified.
 */
async function defaultProbe({ baseUrl, apiKey, local = false, auth = null }, fetchImpl = globalThis.fetch) {
  const call = async (key) => {
    const headers = { accept: 'application/json' };
    if (key) {
      // Most providers want a bearer token; some want their own header.
      headers.authorization = `Bearer ${key}`;
      if (auth?.header) headers[auth.header] = key;
      if (auth?.extra) Object.assign(headers, auth.extra);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let res;
    try {
      // a request that carries the key never follows a redirect: it could lead to another host
      res = await fetchImpl(`${baseUrl}/models`, { headers, signal: controller.signal, ...(key ? { redirect: 'manual' } : {}) });
    } catch (err) {
      if (err?.name === 'AbortError') throw new ConnectError('probe.timeout', 'Provider did not answer within 10s');
      throw new ConnectError('probe.failed', `Could not reach ${baseUrl}`);
    } finally {
      clearTimeout(timer);
    }
    if (key && (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400))) throw new ConnectError('probe.redirect', 'The provider sent us elsewhere');
    return res;
  };

  // A local server has no key to check: it is enough that it answers at all.
  if (local) {
    for (const url of localCandidates(baseUrl)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: controller.signal });
        if (res.status < 500) return { ok: true, keyVerified: false };
      } catch {
        // Try the next address.
      } finally {
        clearTimeout(timer);
      }
    }
    throw new ConnectError('probe.failed', `Could not reach ${baseUrl}`);
  }

  const anonymous = await call(undefined);
  const guarded = [400, 401, 403].includes(anonymous.status);

  // A 404 on the anonymous call is ambiguous: Google's OpenAI-compatible
  // model list answers 404 without a key and 400 "please pass a valid API
  // key" with a bad one. So a 404 with a key in hand is worth testing too.
  const ambiguous = anonymous.status === 404 && Boolean(apiKey);

  if (!guarded && !ambiguous) {
    if (anonymous.status >= 500) throw new ConnectError('probe.unavailable', `Provider returned ${anonymous.status}`);
    // Public list: reachable, key genuinely untested.
    return { ok: true, keyVerified: false };
  }

  if (!apiKey) throw new ConnectError('probe.unauthorized', 'This provider needs an API key');

  const signed = await call(apiKey);
  if (signed.status === 401 || signed.status === 403 || signed.status === 400) {
    throw new ConnectError('probe.unauthorized', 'The provider rejected that key');
  }
  if (signed.status >= 500) throw new ConnectError('probe.unavailable', `Provider returned ${signed.status}`);
  // refused or unknown without the key and answered with it (Google: 404, then 200): the key was accepted
  if (guarded || signed.status === 200) return { ok: true, keyVerified: true };
  // The anonymous list was 404 and the signed one was not a clear yes or no:
  // the key may still be fine, so connect without claiming it was verified.
  return { ok: true, keyVerified: false };
}

/** E1: a built-in local provider, or one the person added at an address on this PC or this network (loopback, 10.x, 172.16-31.x, 192.168.x, .local, .lan, no dot). */
export function onThisNetwork(provider, baseUrl) {
  if (provider?.kind === 'local') return true;
  if (!provider?.custom) return false;
  let host;
  try { host = new URL(baseUrl).hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  return host === 'localhost' || host === '::1' || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || !host.includes('.') || /\.(local|lan|internal|home\.arpa)$/.test(host);
}

/**
 * @param {{
 *   secrets: { set(k: string, v: string): Promise<void>|void, get(k: string): Promise<string|null>|string|null, delete(k: string): Promise<void>|void },
 *   probe?: (config: { baseUrl: string, apiKey?: string }) => Promise<unknown>,
 *   catalog?: ReadonlyArray<any>
 * }} deps
 */
/** The providers known to answer no chat, a free model's included, without a valid key. An added provider is not known. */
const KEY_REQUIRED = new Set(['nvidia', 'anthropic', 'openai', 'google', 'openrouter', 'deepseek', 'groq', 'together', 'mistral', 'xai', 'fireworks', 'cerebras']);

export function createProviderRegistry({ secrets, probe = defaultProbe, catalog: builtIn = PROVIDERS, discover = discoverModels, windows = withLocalWindows, modelTtlMs = 5 * 60_000, managed = null }) {
  // The built-in providers, then any the person added (custom: true).
  const catalog = [...builtIn];
  /** @type {Map<string, { status: Status, baseUrl: string, maskedKey: string, lastError: string|null, connectedAt: string|null }>} */
  const state = new Map();
  /** @type {Map<string, { at: number, models: any[] }>} */
  const modelCache = new Map();

  const blank = (provider) => ({
    status: /** @type {Status} */ ('disconnected'),
    baseUrl: provider?.defaultBaseUrl ?? '',
    maskedKey: '',
    lastError: null,
    connectedAt: null,
    keyVerified: false,
  });

  /** Public projection: never includes the secret. */
  function list() {
    return catalog.map((provider) => {
      const s = state.get(provider.id) ?? blank(provider);
      return {
        id: provider.id,
        name: provider.name,
        tagline: provider.tagline,
        kind: provider.kind,
        recommended: Boolean(provider.recommended),
        toolChoice: provider.toolChoice === true,
        custom: Boolean(provider.custom),
        docsUrl: provider.docsUrl ?? '',
        defaultBaseUrl: provider.defaultBaseUrl ?? '',
        // Which header the key belongs in. Names only, never the key itself.
        auth: provider.auth ?? null,
        // LOCAL-MODELS: Bunny local is 'connected' when it has a downloaded model, and has no address or key stored anywhere
        status: provider.kind === 'managed' ? (managed?.status?.(provider.id) ?? 'disconnected') : s.status,
        baseUrl: provider.kind === 'managed' ? (managed?.baseUrl?.(provider.id) ?? '') : s.baseUrl, // LM-2: looked up when asked, never stored; empty while the runtime is stopped
        maskedKey: s.status === 'connected' ? s.maskedKey : '',
        lastError: s.lastError,
        connectedAt: s.connectedAt,
        keyVerified: s.status === 'connected' ? s.keyVerified : false,
        keyRefused: s.status === 'connected' && s.keyRefused === true, // kept for this run only
        keyCheckable: KEY_REQUIRED.has(provider.id) && !provider.custom, // whether an answered chat can prove the key
      };
    });
  }

  function requireProvider(id) {
    const provider = catalog.find((p) => p.id === id);
    if (!provider) throw new ConnectError('provider.unknown', `No provider with id "${id}"`);
    return provider;
  }

  async function connect(id, input) {
    const provider = requireProvider(id);
    const config = validateInput(provider, input);

    state.set(id, { ...blank(provider), baseUrl: config.baseUrl, status: 'connecting' });

    let probeResult;
    try {
      // A local server is probed differently: there is no key to verify.
      // Some providers want the key in their own header.
      probeResult = await probe({
        ...config,
        local: provider?.kind === 'local',
        auth: provider?.auth ?? null,
      });
    } catch (err) {
      const message = err instanceof ConnectError ? err.message : 'Could not verify this provider';
      state.set(id, { ...blank(provider), baseUrl: config.baseUrl, status: 'error', lastError: message });
      throw err instanceof ConnectError ? err : new ConnectError('probe.failed', message);
    }

    // Probe passed: only now does the secret exist.
    if (config.apiKey) {
      try { await secrets.set(`provider:${id}`, config.apiKey); }
      catch { // never leave it 'connecting', and never show the system's own error text
        const message = 'The key could not be saved on this computer. Try again.';
        state.set(id, { ...blank(provider), baseUrl: config.baseUrl, status: 'error', lastError: message });
        throw new ConnectError('secret.failed', message);
      }
    }

    state.set(id, {
      status: 'connected',
      baseUrl: config.baseUrl,
      maskedKey: config.apiKey ? maskSecret(config.apiKey) : '',
      lastError: null,
      connectedAt: new Date().toISOString(),
      keyVerified: Boolean(probeResult?.keyVerified),
    });
    modelCache.delete(id);

    return list().find((p) => p.id === id);
  }

  async function disconnect(id) {
    const provider = requireProvider(id);
    await secrets.delete(`provider:${id}`);
    modelCache.delete(id);
    state.set(id, blank(provider));
    return list().find((p) => p.id === id);
  }

  /** F7: is this connection still good? Uses the stored key and the stored address only; changes nothing. */
  async function test(id) {
    const provider = requireProvider(id);
    if (provider.kind === 'managed') {
      if (managed?.status?.(id) !== 'connected') throw new ConnectError('test.notConnected', `${provider.name} is not connected`);
      return { ok: true, message: 'Connected. A model on this PC is ready.' };
    }
    const current = state.get(id);
    if (current?.status !== 'connected') throw new ConnectError('test.notConnected', `${provider.name} is not connected`);
    if (provider.kind === 'oauth') { await models(id, { refresh: true }); return { ok: true, message: 'Connected. The sign-in was accepted.' }; }
    const local = provider.kind === 'local';
    const apiKey = local ? undefined : ((await secrets.get(`provider:${id}`)) ?? undefined);
    let result;
    try { result = await probe({ baseUrl: current.baseUrl, apiKey, local, auth: provider.auth ?? null }); }
    catch (err) { throw err instanceof ConnectError ? err : new ConnectError('probe.failed', 'Could not verify this provider'); }
    if (local) return { ok: true, message: 'Connected. The server answered.' };
    // an accepted key is no longer 'unverified'; not when the connection changed while the probe was out (every change replaces the object)
    if (result?.keyVerified && state.get(id) === current) state.set(id, { ...current, keyVerified: true, keyRefused: false });
    return { ok: true, message: result?.keyVerified ? 'Connected. The key was accepted.' : 'Reached, but this provider does not check keys on this call.' };
  }

  /**
   * F7: a new key for a connected provider. It is tried against the STORED address; until it passes, nothing changes, so the old key keeps working.
   * A key the call cannot check is saved only when the person says so (`unverified`).
   */
  async function replaceKey(id, apiKey, { unverified = false } = {}) {
    const provider = requireProvider(id);
    const current = state.get(id);
    if (provider.kind === 'local' || provider.kind === 'oauth' || provider.kind === 'managed') throw new ConnectError('key.notApplicable', `${provider.name} has no key to change`);
    if (current?.status !== 'connected') throw new ConnectError('key.notConnected', `${provider.name} is not connected`);
    const { apiKey: key } = validateInput(provider, { apiKey, baseUrl: current.baseUrl });
    let result;
    try { result = await probe({ baseUrl: current.baseUrl, apiKey: key, local: false, auth: provider.auth ?? null }); }
    catch (err) { throw err instanceof ConnectError ? err : new ConnectError('probe.failed', 'Could not verify this provider'); }
    const keyVerified = Boolean(result?.keyVerified);
    if (!keyVerified && !unverified) return { saved: false, unverified: true };
    try { await secrets.set(`provider:${id}`, key); }
    catch { throw new ConnectError('secret.failed', 'The new key could not be saved. The old one is still in use.'); }
    state.set(id, { ...current, maskedKey: maskSecret(key), keyVerified, keyRefused: false, lastError: null });
    modelCache.delete(id);
    return { saved: true, provider: list().find((p) => p.id === id) };
  }

  /**
   * Connect a provider that signs in with a token.
   *
   * The token has just been issued by the provider, so there is nothing to
   * probe: it is stored, and the provider is connected.
   */
  async function connectWithToken(id, token) {
    const provider = requireProvider(id);
    if (provider.kind !== 'oauth') {
      throw new ConnectError('oauth.notApplicable', `${provider.name} is connected with a key, not a sign-in`);
    }
    const value = String(token ?? '').trim();
    if (!value) throw new ConnectError('oauth.noToken', 'No token was given', 'token');

    const baseUrl = provider.oauth?.baseUrl ?? provider.defaultBaseUrl ?? '';
    await secrets.set(`provider:${id}`, value);
    state.set(id, {
      ...blank(provider),
      baseUrl,
      status: 'connected',
      maskedKey: maskSecret(value),
      lastError: null,
      connectedAt: new Date().toISOString(),
      keyVerified: true,
    });
    modelCache.delete(id);
    return list().find((p) => p.id === id);
  }

  /**
   * Models this provider serves. Cached briefly, because every provider rate
   * limits model lists and the list rarely changes.
   */
  async function models(id, { refresh = false } = {}) {
    const provider = requireProvider(id);
    if (provider.kind === 'managed') { // the list is what is on disk (LM-3), never a running server's answer
      if (managed?.status?.(id) !== 'connected') throw new ConnectError('models.notConnected', `${provider.name} is not connected`);
      return managed.models(id);
    }
    const current = state.get(id);

    if (!current || current.status !== 'connected') {
      throw new ConnectError('models.notConnected', `${provider.name} is not connected`);
    }

    const cached = modelCache.get(id);
    if (!refresh && cached && Date.now() - cached.at < modelTtlMs) return cached.models;

    const apiKey = await secrets.get(`provider:${id}`);
    const list = await discover({
      baseUrl: current.baseUrl,
      apiKey: apiKey ?? undefined,
      // A local server speaks its own dialect, so it is asked in more than one way.
      local: provider?.kind === 'local',
      auth: provider?.auth ?? null,
    });

    // E1: a local or custom server on this PC or this network seldom reports its window: ask Ollama, else assume a small one (never "large")
    const withWindows = onThisNetwork(provider, current.baseUrl) ? await windows(list, { baseUrl: current.baseUrl }).catch(() => list) : list;
    modelCache.set(id, { at: Date.now(), models: withWindows });
    return withWindows;
  }

  /**
   * Restore connections saved by a previous run, without re-probing.
   * The secret itself is already in the credential store; only metadata lives here.
   */
  function hydrate(entries = []) {
    for (const entry of entries) {
      const provider = catalog.find((p) => p.id === entry?.id);
      if (!provider) continue;
      state.set(entry.id, {
        status: 'connected',
        baseUrl: entry.baseUrl || provider.defaultBaseUrl || '',
        maskedKey: entry.maskedKey ?? '',
        lastError: null,
        connectedAt: entry.connectedAt ?? new Date().toISOString(),
        keyVerified: Boolean(entry.keyVerified),
      });
    }
  }

  /**
   * Add a provider the person describes: any server that speaks the OpenAI shape.
   * Replaces an earlier custom one with the same id; built-in ids are refused.
   */
  function addProvider(def) {
    const existing = catalog.findIndex((p) => p.id === def.id);
    if (existing >= 0 && !catalog[existing].custom) throw new ConnectError('provider.taken', 'That name belongs to a built-in provider', 'name');
    const provider = Object.freeze({ ...def, custom: true });
    if (existing >= 0) catalog.splice(existing, 1, provider); else catalog.push(provider);
    return provider;
  }

  async function removeProvider(id) {
    const at = catalog.findIndex((p) => p.id === id);
    if (at < 0 || !catalog[at].custom) throw new ConnectError('provider.notCustom', 'Only providers you added can be removed');
    await secrets.delete(`provider:${id}`);
    modelCache.delete(id);
    state.delete(id);
    catalog.splice(at, 1);
  }

  const find = (id) => catalog.find((p) => p.id === id) ?? null;

  /**
   * Before a chat request: the connection whose key is about to be used, or null when its answer could say nothing about the key
   * (no single connection at this address). Only a provider known to refuse a chat without a key can prove it; a 401 counts for any.
   */
  function keyTicket(baseUrl) {
    const at = catalog.filter((p) => p.kind === 'apiKey' && state.get(p.id)?.status === 'connected' && state.get(p.id).baseUrl === baseUrl);
    return at.length === 1 ? { id: at[0].id, current: state.get(at[0].id), proves: KEY_REQUIRED.has(at[0].id) && !at[0].custom } : null;
  }

  /** How the provider answered that request. Says whether the mark changed; nothing changes when the connection did in the meantime. */
  function keyAnswered(ticket, status) {
    if (!ticket || state.get(ticket.id) !== ticket.current) return false;
    const { current } = ticket;
    if (status === 200 && ticket.proves && (!current.keyVerified || current.keyRefused)) state.set(ticket.id, { ...current, keyVerified: true, keyRefused: false });
    else if (status === 200 && current.keyRefused) state.set(ticket.id, { ...current, keyRefused: false }); // answered again (a 401 can be about credit too); it still proves nothing
    else if (status === 401 && !current.keyRefused) state.set(ticket.id, { ...current, keyVerified: false, keyRefused: true });
    else return false;
    return true;
  }

  // Whatever writes a provider's secret or state takes its turn, per provider: a Disconnect pressed while a new key is still being tried
  // comes after it, so it can never be undone by it.
  const turns = new Map();
  const inTurn = (write) => (id, ...rest) => {
    const run = (turns.get(id) ?? Promise.resolve()).then(() => write(id, ...rest));
    turns.set(id, run.catch(() => {}));
    return run;
  };

  return {
    list, connect: inTurn(connect), test, replaceKey: inTurn(replaceKey), connectWithToken: inTurn(connectWithToken), disconnect: inTurn(disconnect),
    models, hydrate, addProvider, removeProvider: inTurn(removeProvider), find, keyTicket, keyAnswered,
  };
}

/** Dev/test store. Not for real keys: process memory only. */
export function memorySecretStore() {
  const map = new Map();
  return {
    set: (k, v) => void map.set(k, v),
    get: (k) => map.get(k) ?? null,
    delete: (k) => void map.delete(k),
    _dump: () => [...map.keys()],
  };
}
