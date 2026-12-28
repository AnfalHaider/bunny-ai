/**
 * Files a saved page or style sheet names but the folder does not have. Reads only files: nothing is run or fetched, so what scripts load, outside addresses and script errors are not seen.
 * Silent for web addresses, data:, #, root paths, template marks and any project with a package.json (a build may make or move the files).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const PAGES = new Set(['.html', '.htm', '.css']);
const MAX_FILES = 20;
const MAX_BYTES = 1_048_576;
const MAX_NAMES = 10;

const CSS_URL = /\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/gi;
const attr = (name) => new RegExp(`(?<![-\\w])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'gi');
const values = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');

/** The addresses a page or a style sheet names, in the order written by kind. */
function referencesIn(text, isCss) {
  if (isCss) return values(text.replace(/\/\*[\s\S]*?\*\//g, ''), CSS_URL);
  const page = text.replace(/<!--[\s\S]*?-->/g, '').replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1'); // what a script writes into the page is not read
  const found = [];
  for (const [tag, name] of page.matchAll(/<([a-z][\w-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    found.push(...values(tag, attr('src')));
    if (/^(?:link|script)$/i.test(name)) found.push(...values(tag, attr('href')));
    for (const set of values(tag, attr('srcset'))) if (!/^\s*data:/i.test(set)) found.push(...set.split(',').map((part) => part.trim().split(/\s+/)[0]));
    for (const style of values(tag, attr('style'))) found.push(...values(style, CSS_URL));
  }
  for (const m of page.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) found.push(...values(m[1], CSS_URL));
  return found;
}

/** The local file an address names, without its query and fragment, or '' for one that is not checked. */
function localPath(ref) {
  const address = ref.trim();
  if (!address || /^(?:[a-z][a-z0-9+.-]*:|[\\/#?])/i.test(address) || /\{\{|\$\{|<%/.test(address)) return '';
  const path = address.split(/[?#]/)[0];
  try { return decodeURIComponent(path); } catch { return path; }
}

const under = (base, target) => { const r = relative(base, target); return !isAbsolute(r) && r !== '..' && !r.startsWith(`..${sep}`); };
/** The folders from this one up to the work folder, nearest first. */
function upTo(root, dir) { const out = [dir]; while (out.at(-1) !== root && under(root, dirname(out.at(-1)))) out.push(dirname(out.at(-1))); return out; }

/**
 * @param {string} root the work folder
 * @param {string[]} written the paths the reply saved
 * @param {(rel: string) => boolean} [canRead] the workspace's read gate
 * @returns {string[]} one sentence for each missing or climbing name, at most 10
 */
export function pageRefs(root, written, canRead = () => true) {
  const base = resolve(root);
  const out = [];
  const files = [...new Set(written.map((p) => resolve(base, String(p))))].filter((f) => PAGES.has(extname(f).toLowerCase()) && under(base, f)).slice(-MAX_FILES);
  for (const file of files) {
    const name = relative(base, file).split(sep).join('/');
    const folders = upTo(base, dirname(file));
    let text;
    try {
      if (folders.some((d) => existsSync(join(d, 'package.json'))) || !canRead(name) || statSync(file).size > MAX_BYTES) continue;
      text = readFileSync(file, 'utf8');
    } catch { continue; }
    const site = folders.filter((d) => existsSync(join(d, 'index.html'))).at(-1); // the topmost one: a page in a subfolder may link upward inside the site
    for (const ref of new Set(referencesIn(text, extname(file).toLowerCase() === '.css').map(localPath).filter(Boolean))) {
      const target = resolve(dirname(file), ref);
      if (site && !under(site, target)) out.push(`${name} names ${ref}, which is above the folder that holds index.html: it works here and breaks when that folder is published alone.`);
      else if (!under(base, target) || !existsSync(target)) out.push(`${name} names ${ref}, which is not in the folder.`);
      if (out.length >= MAX_NAMES) return out;
    }
  }
  return out;
}
