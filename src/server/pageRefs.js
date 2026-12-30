/**
 * Files a saved page or style sheet names but the folder does not have. Reads only files: nothing is run or fetched, so what scripts load, outside addresses and script errors are not seen.
 * Silent for web addresses, data:, #, root paths, template marks and any project with a package.json (a build may make or move the files).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isLinkedElsewhere } from './linked.js';

const PAGES = new Set(['.html', '.htm', '.css']);
const MAX_FILES = 20;
const MAX_BYTES = 1_048_576;
const MAX_NAMES = 10;
const MAX_REFS = 500;

// Every pattern here has a length limit, and the page is walked once: a crafted file cannot make the reading slow.
const CSS_URL = /\burl\(\s{0,20}(?:"([^"\n]{0,300})"|'([^'\n]{0,300})'|([^"'()\s]{1,300}))\s{0,20}\)/gi;
const cssAddresses = (text) => [...text.matchAll(CSS_URL)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');

/** A style sheet without its comments. */
function uncommented(css) {
  let out = ''; let i = 0;
  for (;;) {
    const a = css.indexOf('/*', i);
    if (a < 0) return out + css.slice(i);
    out += css.slice(i, a);
    const z = css.indexOf('*/', a + 2);
    if (z < 0) return out;
    i = z + 2;
  }
}

/** The start tags of a page, each with its attributes, and what a style element holds. Comments and what is inside a script are not read. */
function* tags(page) {
  const lower = page.toLowerCase();
  const space = /\s/;
  let i = 0;
  const skip = () => { while (i < page.length && (space.test(page[i]) || page[i] === '/')) i += 1; };
  const word = (stop) => { const start = i; while (i < page.length && !stop.test(page[i])) i += 1; return page.slice(start, i); };
  while ((i = page.indexOf('<', i)) >= 0) {
    if (page.startsWith('<!--', i)) { const z = page.indexOf('-->', i + 4); if (z < 0) return; i = z + 3; continue; }
    i += 1;
    if (!/[a-z]/i.test(page[i] ?? '')) continue;
    const name = word(/[\s/>]/).toLowerCase();
    const attrs = new Map();
    for (skip(); i < page.length && page[i] !== '>'; skip()) {
      const key = (page[i] === '=' ? page[i++] : word(/[\s=/>]/)).toLowerCase();
      while (space.test(page[i] ?? '')) i += 1;
      if (page[i] !== '=') continue;
      i += 1;
      while (space.test(page[i] ?? '')) i += 1;
      let value;
      if (page[i] === '"' || page[i] === "'") { const z = page.indexOf(page[i], i + 1); if (z < 0) return; value = page.slice(i + 1, z); i = z + 1; } else value = word(/[\s>]/);
      if (!attrs.has(key)) attrs.set(key, value);
    }
    if (i >= page.length) return;
    i += 1;
    let body = '';
    if (name === 'script' || name === 'style') {
      const z = lower.indexOf(`</${name}`, i);
      if (name === 'style') body = page.slice(i, z < 0 ? page.length : z);
      i = z < 0 ? page.length : z;
    }
    yield { name, attrs, body };
  }
}

/** The addresses a page or a style sheet names, at most MAX_REFS of them. Added one by one: a very long list must not overflow the stack. */
function referencesIn(text, isCss) {
  const found = [];
  const add = (list) => { for (const item of list) { if (found.length >= MAX_REFS) return; found.push(item); } };
  if (isCss) { add(cssAddresses(uncommented(text))); return found; }
  for (const { name, attrs, body } of tags(text)) {
    if (found.length >= MAX_REFS) break;
    if (attrs.has('src')) add([attrs.get('src')]);
    if ((name === 'link' || name === 'script') && attrs.has('href')) add([attrs.get('href')]);
    const set = attrs.get('srcset');
    if (set && !/^\s*data:/i.test(set)) add(set.split(',', MAX_REFS).map((part) => part.trim().split(/\s+/)[0]));
    if (attrs.has('style')) add(cssAddresses(attrs.get('style')));
    if (body && name === 'style') add(cssAddresses(uncommented(body)));
  }
  return found;
}

/**
 * A name that may be said back. The words come from a file, so only a short name made of file-name characters (no markdown, no address, no other kinds of space),
 * of few words, ending in an extension. It is always shown as code.
 */
const sayable = (path) => path.length <= 100 && /^[\p{L}\p{M}\p{N}._/@+, ~()-]*\.[A-Za-z0-9]{1,8}$/u.test(path) && !path.includes('//') && path.split(' ').length <= 4 && path.split(/[ ._/@+,~()-]+/).length <= 10;

/** The local file an address names, without its query and fragment, or '' for one that is not checked. */
function localPath(ref) {
  const address = ref.trim();
  if (!address || /^(?:[a-z][a-z0-9+.-]*:|[\\/#?])/i.test(address) || /\{\{|\$\{|<%/.test(address)) return '';
  const path = address.split(/[?#]/)[0];
  let decoded = path;
  try { decoded = decodeURIComponent(path); } catch { /* not encoded */ }
  return sayable(decoded) ? decoded : '';
}

const under = (base, target) => { const r = relative(base, target); return !isAbsolute(r) && r !== '..' && !r.startsWith(`..${sep}`); };
/** The folders from this one up to the work folder, nearest first. */
function upTo(root, dir) { const out = [dir]; while (out.at(-1) !== root && under(root, dirname(out.at(-1)))) out.push(dirname(out.at(-1))); return out; }

/**
 * Is a file or folder on the way to this one named with other capital letters on the disk? Windows opens it anyway; most web servers do not.
 * Judged on the resolved target, never on the written path: a ".." in a name must not get another folder listed. The part shared with the page's own folder is not looked at.
 */
function otherCapitals(base, from, target, listing) {
  const own = relative(base, from).split(sep);
  const parts = relative(base, target).split(sep);
  let shared = 0;
  while (shared < parts.length && own[shared] === parts[shared]) shared += 1;
  let dir = join(base, ...parts.slice(0, shared));
  for (const part of parts.slice(shared)) {
    if (!listing.has(dir)) { try { listing.set(dir, readdirSync(dir)); } catch { return false; } }
    const names = listing.get(dir);
    if (!names.includes(part) && names.some((n) => n.toLowerCase() === part.toLowerCase())) return true;
    dir = join(dir, part);
  }
  return false;
}

/**
 * @param {string} root the work folder
 * @param {string[]} written the paths the reply saved
 * @param {(rel: string, text: string) => boolean} [maySay] may this file's words be repeated? (the workspace's mayQuote: not denied, not asked about, no secrets)
 * @param {(rel: string) => boolean} [mayName] may anything be learned about this path? (the workspace's mayName: inside by its real path, and no read rule on it)
 * @returns {string[]} one sentence for each missing or climbing name, at most 10
 */
export function pageRefs(root, written, maySay = () => true, mayName = () => true) {
  const base = resolve(root);
  const out = [];
  const listing = new Map();
  const files = [...new Set(written.map((p) => resolve(base, String(p))))].filter((f) => PAGES.has(extname(f).toLowerCase()) && under(base, f)).slice(-MAX_FILES);
  for (const file of files) {
    const name = relative(base, file).split(sep).join('/');
    const shown = sayable(name) ? `\`${name}\`` : 'A saved page';
    const folders = upTo(base, dirname(file));
    let text; let refs;
    try {
      if (folders.some((d) => existsSync(join(d, 'package.json'))) || isLinkedElsewhere(file) || statSync(file).size > MAX_BYTES) continue;
      text = readFileSync(file, 'utf8');
      if (!maySay(name, text)) continue;
      refs = new Set(referencesIn(text, extname(file).toLowerCase() === '.css').map(localPath).filter(Boolean));
    } catch { continue; } // an optional check never stops the reply
    const site = folders.filter((d) => existsSync(join(d, 'index.html'))).at(-1); // the topmost one: a page in a subfolder may link upward inside the site
    for (const ref of refs) {
      const target = resolve(dirname(file), ref);
      if (under(base, target) && !mayName(relative(base, target).split(sep).join('/'))) continue; // not even whether it is there
      if (site && !under(site, target)) out.push(`${shown} names \`${ref}\`, which is above the folder that holds index.html: it works here and breaks when that folder is published alone.`);
      else if (!under(base, target) || !existsSync(target)) out.push(`${shown} names \`${ref}\`, which is not in the folder.`);
      else if (otherCapitals(base, dirname(file), target, listing)) out.push(`${shown} names \`${ref}\` with capital letters that differ from the file; most web servers will not find it.`);
      if (out.length >= MAX_NAMES) return out;
    }
  }
  return out;
}
