// Writes the About "Thanks" rows of the libraries copied into src/vendor and src/ui/vendor, from each folder's own SOURCE.json and licence file.
// node scripts/build-thanks.mjs          rewrites src/ui/settings.html
// node scripts/build-thanks.mjs --check  fails when the page does not match
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const PAGE = new URL('src/ui/settings.html', root);
const START = '<!-- vendored: written by scripts/build-thanks.mjs -->';
const END = '<!-- /vendored -->';
const NONE = 'no copyright line of its own'; // the Mozilla licence has none; the notices file says so
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The copyright line of a licence text: from "Copyright" on, with the next line when the first one ends at the year. */
export function copyrightOf(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const at = lines.findIndex((l) => /Copyright (?:\([cC]\)|©|\d{4})/.test(l));
  if (at < 0) return NONE;
  const first = lines[at].slice(lines[at].search(/Copyright (?:\(|©|\d)/)).trim();
  return /\d{4}[.,]?$/.test(first) && lines[at + 1]?.trim() ? `${first} ${lines[at + 1].trim()}` : first;
}

export async function vendoredRows() {
  const rows = [];
  for (const base of ['src/ui/vendor/', 'src/vendor/']) {
    const entries = await readdir(new URL(base, root), { withFileTypes: true });
    for (const { name } of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const dir = new URL(`${base}${name}/`, root);
      const source = JSON.parse(await readFile(new URL('SOURCE.json', dir), 'utf8'));
      const file = (await readdir(dir)).find((f) => /^licen[cs]e(\.md|\.txt)?$/i.test(f));
      if (!source.licence || !file) throw new Error(`${base}${name}: SOURCE.json must name a licence, and the licence file must be beside it`);
      rows.push(`<li><b>${name[0].toUpperCase()}${name.slice(1)}</b>: ${escape(source.licence)}, ${escape(copyrightOf(await readFile(new URL(file, dir), 'utf8')))}</li>`);
    }
  }
  return rows;
}

export async function thanksPage() {
  const page = await readFile(PAGE, 'utf8');
  const eol = page.includes('\r\n') ? '\r\n' : '\n';
  const from = page.indexOf(START);
  const to = page.indexOf(END);
  if (from < 0 || to < from) throw new Error('the markers of the vendored rows are missing from settings.html');
  const pad = page.slice(page.lastIndexOf('\n', from) + 1, from);
  return { page, built: page.slice(0, from + START.length) + eol + (await vendoredRows()).map((r) => pad + r).join(eol) + eol + pad + page.slice(to) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { page, built } = await thanksPage();
  if (process.argv.includes('--check')) { if (built !== page) { console.error('About "Thanks" is out of date: run node scripts/build-thanks.mjs'); process.exit(1); } }
  else await writeFile(PAGE, built);
}
