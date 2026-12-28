/**
 * Search Hugging Face for model files (spec section 16, with Security's conditions). Listings only: nothing is downloaded, written or given to a model, and it does not judge whether a file fits.
 * Sent: the typed words (at most 100 characters) and fixed filters, to huggingface.co, with a generic user agent and no token. Redirects are not followed. One request at a time.
 * Every answer is read by field name and checked; text that reaches the screen is matched against a plain pattern or stripped of control and direction characters.
 */
import { cleanLabel } from './ggufHeader.js';

const HUB = 'https://huggingface.co';
const SEARCH_BYTES = 1024 * 1024;
const LISTING_BYTES = 2 * 1024 * 1024;
const MAX_FILE_BYTES = 200 * 1024 ** 3;
const WINDOW_MS = 5 * 60_000;
const WINDOW_REQUESTS = 100; // Hugging Face's own limit seen on 2026-12-29 is 500 in five minutes
const RESULTS = 20;
const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const LINK = /^(?:https:\/\/)?huggingface\.co\/([^/?#\s]+\/[^/?#\s]+)(?:[/?#].*)?$/i;
const FILE = /^[A-Za-z0-9._-]{1,123}\.gguf$/i; // the top folder only: no path characters
const SPLIT = /-\d{5}-of-\d{5}\.gguf$/i;
const VISION = /mmproj/i;
const COMMIT = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const UNCENSORED = /uncensored|abliterat|heretic/i;
const TEXT_TASKS = new Set(['text-generation', 'image-text-to-text', 'conversational']);
/** The default file of a repo, best first: Q4_K_M, else the next smaller. */
const QUANTS = ['q4_k_m', 'q4_k_s', 'q4_0', 'iq4_nl', 'iq4_xs', 'q3_k_l', 'q3_k_m', 'iq3_m', 'iq3_s', 'q3_k_s', 'iq3_xs', 'q2_k', 'iq2_m', 'iq2_s'];

export class SearchError extends Error {
  constructor(code, message) { super(message); this.name = 'SearchError'; this.code = code; }
}
const OFFLINE = () => new SearchError('search.offline', 'No connection to Hugging Face. Your downloaded models still work.');
const BUSY = () => new SearchError('search.busy', 'Hugging Face asked Bunny to wait. Try again in a few minutes.');
const TOO_BIG = () => new SearchError('search.tooBig', 'Hugging Face sent more than Bunny reads.');
const BAD = () => new SearchError('search.bad', 'Hugging Face sent an answer Bunny cannot read.');

const repoName = (v) => (typeof v === 'string' && REPO.test(v) && !v.includes('..') ? v : null);
const first = (v) => (Array.isArray(v) ? v[0] : v);

function usableFiles(siblings) {
  return (Array.isArray(siblings) ? siblings : []).flatMap((s) => {
    const name = s?.rfilename;
    const size = s?.lfs?.size ?? s?.size;
    const sha256 = s?.lfs?.sha256;
    if (typeof name !== 'string' || !FILE.test(name) || SPLIT.test(name) || VISION.test(name)) return [];
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE_BYTES || typeof sha256 !== 'string' || !SHA256.test(sha256)) return [];
    return [{ file: name, size, sha256 }];
  }).sort((a, b) => b.size - a.size);
}

/** The results of one listing, largest file first; empty when the repo is one Bunny does not show. */
function results(repo, info, architectures) {
  const arch = info?.gguf?.architecture;
  if (info?.id !== repo || info.gated !== false || info.private === true || !COMMIT.test(String(info.sha ?? ''))) return [];
  if (typeof arch !== 'string' || !architectures.has(arch) || (info.pipeline_tag != null && !TEXT_TASKS.has(info.pipeline_tag))) return [];
  const tags = (Array.isArray(info.tags) ? info.tags : []).filter((t) => typeof t === 'string');
  const tag = (prefix) => tags.find((t) => t.startsWith(prefix))?.slice(prefix.length);
  const licence = first(info.cardData?.license) ?? tag('license:');
  const base = first(info.cardData?.base_model) ?? tag('base_model:quantized:') ?? tag('base_model:');
  const context = info.gguf.context_length;
  const [uploader] = repo.split('/');
  return usableFiles(info.siblings).map((f) => ({
    repo, uploader, revision: info.sha, file: f.file, size: f.size, sha256: f.sha256,
    licence: typeof licence === 'string' ? cleanLabel(licence, 60).trim() || null : null,
    baseModel: repoName(base),
    architecture: arch,
    contextLength: Number.isSafeInteger(context) && context > 0 ? context : null,
    uncensoredHint: [repo, f.file, ...tags].some((t) => UNCENSORED.test(t)),
    gated: info.gated, // the listing's own word; anything but false was dropped above
  }));
}

function defaultFile(list) {
  for (const q of QUANTS) {
    const hit = list.find((r) => new RegExp(`(^|[._-])${q}\\.gguf$`, 'i').test(r.file));
    if (hit) return hit;
  }
  return list[list.length - 1];
}

/**
 * @param {object} o
 * @param {(url:string, init:{headers:object, signal:AbortSignal})=>Promise<{status:number, headers:object, body:AsyncIterable<Buffer>}>} o.fetchImpl  one request, redirects NOT followed
 * @param {Iterable<string>} o.architectures  what the pinned runtime can run
 */
export function createLocalSearch({ fetchImpl, architectures, clock = Date.now, timeoutMs = 10_000 }) {
  const known = new Set(architectures);
  const kept = new Map(); // address -> parsed answer, for this session
  let sent = []; let waitUntil = 0; let queue = Promise.resolve();

  async function request(url, cap, signal) {
    signal?.throwIfAborted();
    if (kept.has(url)) return kept.get(url);
    const now = clock();
    sent = sent.filter((t) => now - t < WINDOW_MS);
    if (now < waitUntil || sent.length >= WINDOW_REQUESTS) throw BUSY();
    sent.push(now);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), timeoutMs);
    const either = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    try {
      const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'Bunny' }, signal: either });
      if (res.status === 429) { waitUntil = now + WINDOW_MS; throw BUSY(); }
      if (res.status !== 200) throw BAD();
      const chunks = []; let bytes = 0;
      for await (const chunk of res.body) {
        bytes += chunk.length;
        if (bytes > cap) throw TOO_BIG();
        chunks.push(chunk);
      }
      let value;
      try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw BAD(); }
      kept.set(url, value);
      return value;
    } catch (err) {
      signal?.throwIfAborted();
      throw err instanceof SearchError ? err : OFFLINE();
    } finally { clearTimeout(timer); }
  }
  /** One request at a time, across every caller. */
  const get = (url, cap, signal) => {
    const run = queue.then(() => request(url, cap, signal));
    queue = run.catch(() => {});
    return run;
  };

  async function listing(repo, signal) {
    const [owner, name] = repo.split('/');
    return results(repo, await get(`${HUB}/api/models/${owner}/${name}?blobs=true`, LISTING_BYTES, signal), known);
  }

  return {
    /** One result per repo: its default file. `files(repo)` has the others. */
    async search(text, { signal } = {}) {
      const typed = String(text ?? '').trim();
      if (!typed) return [];
      const pasted = repoName(LINK.exec(typed)?.[1] ?? typed);
      if (pasted) return (await listing(pasted, signal).then((list) => (list.length ? [defaultFile(list)] : [])));
      const query = new URLSearchParams({ search: typed.slice(0, 100), filter: 'gguf', limit: String(RESULTS) });
      const found = await get(`${HUB}/api/models?${query}`, SEARCH_BYTES, signal);
      if (!Array.isArray(found)) throw BAD();
      const out = [];
      for (const hit of found.slice(0, RESULTS)) {
        const repo = repoName(hit?.id);
        if (!repo) continue;
        try {
          const list = await listing(repo, signal);
          if (list.length) out.push(defaultFile(list));
        } catch (err) {
          if (err.code !== 'search.bad' && err.code !== 'search.tooBig') throw err; // one unreadable repo does not lose the others
        }
      }
      return out;
    },
    /** Every usable file of one repo, largest first. */
    async files(repo, { signal } = {}) {
      if (!repoName(repo)) throw BAD();
      return listing(repo, signal);
    },
  };
}
