/**
 * v0.1.20 piece G: web research that follows the sites the person gave.
 *   - researchGate: web_search is refused until each given site's front page was tried; a search for a name that only the person's files or the given pages carry is refused;
 *     a guessed address on a given site (one no read page linked to) is allowed once.
 *   - the source ledger: every address actually fetched or read in this chat (ctx.state.sources). uncitedLinks finds links in the final text that were never read.
 * Nothing here fetches or writes: it reads ctx and the work folder only.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isSecretPath } from './limits.js';
import { isLinkedElsewhere } from '../linked.js';

const URL_RE = /https?:\/\/[^\s<>"'`)\]}]+/gi;
const SEARCH_TOOLS = new Set(['web_search', 'search_web']);
const OPEN_TOOLS = new Set(['browser_open', 'web_fetch', 'read_url']);
const FILE_LIMIT = 20;
const FILE_BYTES = 20000;
const trimUrl = (u) => String(u).replace(/[.,;:!?]+$/, '');

/** A comparable form: lower-case host, no fragment, no trailing slash, no tracking-free query changes. */
export function normUrl(u) {
  try {
    const x = new URL(trimUrl(u));
    if (!/^https?:$/.test(x.protocol)) return null;
    x.hash = '';
    return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`;
  } catch { return null; }
}
const originOf = (u) => { try { return new URL(trimUrl(u)).origin.toLowerCase(); } catch { return null; } };
const hostOf = (u) => { try { return new URL(trimUrl(u)).host.toLowerCase(); } catch { return null; } };

const ledger = (ctx) => {
  const s = ctx.state;
  if (!Array.isArray(s.sources)) s.sources = [];
  return s.sources;
};
const bucket = (ctx) => (ctx.state.g ??= { guessed: 0, links: new Set(), names: new Set() });

/**
 * The files of the work folder that the person's own words name ("the sites in links.md"), as text. Not every file of the folder: a README full of badge and docs links
 * is not a list of sites to follow, and its tool names are not names to keep off the web.
 */
function namedFilesText(ctx) {
  const root = ctx.root;
  if (!root) return '';
  const g = bucket(ctx);
  if (g.folderText !== undefined) return g.folderText;
  if (typeof ctx.canReadFile !== 'function') return ''; // no read gate to ask: no file is opened
  const said = (ctx.typed ?? []).join('\n').toLowerCase();
  let text = '';
  try {
    for (const e of readdirSync(root, { withFileTypes: true }).filter((x) => x.isFile() && /\.(md|txt|json|csv|html?)$/i.test(x.name) && said.includes(x.name.toLowerCase()) && !isSecretPath(x.name) && ctx.canReadFile(x.name)).slice(0, FILE_LIMIT)) {
      try { const full = join(root, e.name); if (!isLinkedElsewhere(full) && statSync(full).size <= FILE_BYTES * 5) text += `\n${readFileSync(full, 'utf8').slice(0, FILE_BYTES)}`; } catch { /* unreadable */ }
    }
  } catch { /* no folder */ }
  g.folderText = text;
  return text;
}

/** The sites the person gave: addresses in their own typed words, and in a file their words name. @returns {string[]} origins (with the written start address kept in `starts`) */
export function givenSites(ctx) {
  const found = new Map(); // origin -> first address as written
  for (const text of [...(ctx.typed ?? []), namedFilesText(ctx)]) for (const m of String(text).matchAll(URL_RE)) { const o = originOf(m[0]); if (o && !found.has(o)) found.set(o, trimUrl(m[0])); }
  return [...found.entries()].map(([origin, start]) => ({ origin, start }));
}

const seenUrl = (ctx, url) => { const n = normUrl(url); return n ? ledger(ctx).some((s) => s.norm === n) : false; };
/** Is this address the site's front page, or the address as the person wrote it? */
const isFront = (url, site) => originOf(url) === site.origin && /^\/?$/.test(new URL(trimUrl(url)).pathname.replace(/\/+$/, '')) || normUrl(url) === normUrl(site.start);
/** Read, or at least tried: a dead, refused or private address must not hold the web search back for good. */
const frontDone = (ctx, site) => [...ledger(ctx).map((s) => s.url), ...(ctx.state.tried ?? [])].some((u) => isFront(u, site));

/** An attempt to open an address, whatever came back. Only the research rule reads it: it is no source, and no name or link comes from it. */
export function triedUrl(ctx, url) {
  const written = String(url ?? '').trim();
  const forms = /^[a-z][a-z0-9+.-]*:\/\//i.test(written) ? [written] : [`https://${written}`, `http://${written}`]; // typed without http://
  for (const form of forms) if (normUrl(form)) (ctx.state.tried ??= []).push(trimUrl(form));
}

/** Capitalised names in some text: two or more capitalised words in a row, or a single capitalised word that is not the first of its sentence. */
function namesIn(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/\b[A-Z][a-zA-Z0-9&'-]{2,}(?:\s+[A-Z][a-zA-Z0-9&'-]{2,})*/g)) {
    const words = m[0].split(/\s+/);
    while (words.length && COMMON.has(words.at(-1).toLowerCase())) words.pop(); // "Brightfen Cloud API" is the name "Brightfen Cloud"
    while (words.length && COMMON.has(words[0].toLowerCase())) words.shift();
    if (!words.length) continue;
    const afterStop = /(?:^|[.!?]\s+|\n\s*|[#>*-]\s+)$/.test(String(text).slice(Math.max(0, m.index - 3), m.index));
    if (words.length >= 2 || !afterStop) out.add(words.join(' ').toLowerCase());
  }
  return out;
}
const COMMON = new Set(['api', 'apis', 'the', 'free', 'tier', 'pricing', 'rate', 'limit', 'limits', 'plan', 'plans', 'json', 'html', 'http', 'https', 'url', 'python', 'javascript', 'github', 'google', 'wikipedia', 'windows', 'linux', 'chrome', 'english']);

/** @returns {null | { error: string }} */
export function researchGate(ctx, name, args) {
  const sites = givenSites(ctx);
  if (!sites.length) return null;
  const g = bucket(ctx);
  if (SEARCH_TOOLS.has(name)) {
    const unread = sites.filter((s) => !frontDone(ctx, s));
    if (unread.length) return { error: `ERROR: the person gave you ${unread[0].start}; follow its links (browser_read numbers) first. Next step: open that address, read it, and open the pages it links to before any web search.` };
    // a name that only the person's files or the given pages carry: the real web has other things under it
    const query = String(args?.query ?? args?.q ?? '');
    const typedText = (ctx.typed ?? []).join('\n').toLowerCase();
    const local = `${namedFilesText(ctx)}\n${[...g.names].join('\n')}`.toLowerCase(); // only the named files and the pages read from given sites
    for (const n of namesIn(query)) {
      if (COMMON.has(n) || typedText.includes(n)) continue;
      if (local.includes(n)) return { error: `ERROR: "${n}" comes from the person's files; searching the real web for it finds other things. Use the given pages. Next step: follow the links on ${sites[0].start}.` };
    }
    return null;
  }
  if (OPEN_TOOLS.has(name)) {
    const url = String(args?.url ?? '');
    const host = hostOf(url);
    if (!host || !sites.some((s) => hostOf(s.start) === host)) return null;
    const n = normUrl(url);
    if (!n || seenUrl(ctx, url) || g.links.size === 0 || g.links.has(n) || sites.some((s) => normUrl(s.start) === n)) return null;
    if (/^\/?$/.test(new URL(trimUrl(url)).pathname)) return null;
    if (g.guessed < 1) { g.guessed += 1; return null; } // one guess is allowed
    return { error: 'ERROR: that address was not linked from any page you read on this site; follow links, do not guess addresses. Next step: open a page you have read again and use the numbers of its links.' };
  }
  return null;
}

/** Every address actually fetched or read in this chat. `text` (the page's words and links), when the caller has it, feeds the link and name checks. */
export function sawSource(ctx, url, text) {
  const norm = normUrl(url);
  if (!norm) return;
  const list = ledger(ctx);
  if (!list.some((s) => s.norm === norm)) list.push({ url: trimUrl(url), norm });
  const body = typeof text === 'string' ? text : '';
  if (!body) return;
  const g = bucket(ctx);
  for (const m of body.matchAll(URL_RE)) { const n = normUrl(m[0]); if (n) g.links.add(n); }
  for (const m of body.matchAll(/(?:href=["']|\]\()(\/[^"')\s]+)/gi)) { try { const n = normUrl(new URL(m[1], url).href); if (n) g.links.add(n); } catch { /* skip */ } }
  for (const n of namesIn(body.slice(0, 20000))) g.names.add(n);
}

/** @returns {string[]} addresses in the final text that were never read in this chat (and were not given by the person) */
export function uncitedLinks(ctx, text) {
  const known = new Set([...ledger(ctx).map((s) => s.norm), ...(ctx.typed ?? []).flatMap((t) => [...String(t).matchAll(URL_RE)].map((m) => normUrl(m[0])))].filter(Boolean));
  const out = [];
  for (const m of String(text ?? '').matchAll(URL_RE)) {
    const u = trimUrl(m[0]);
    const n = normUrl(u);
    if (n && !known.has(n) && !out.includes(u)) out.push(u);
  }
  if (ctx.state.g?.nudgedLinks) return []; // one nudge only
  if (out.length) bucket(ctx).nudgedLinks = true;
  return out.slice(0, 8);
}

/** The line that goes with the table: how many addresses were really read, and which. '' when none. */
export function sourcesLine(ctx) {
  const list = ledger(ctx);
  return list.length ? `Sources read: ${list.length} (${list.slice(0, 12).map((s) => s.url).join(', ')}${list.length > 12 ? ', …' : ''})` : '';
}
