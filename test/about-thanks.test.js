// "Thanks" in About names exactly what ships from others: the adapted code, the direct dependencies and Electron, each with the licence line the notices file has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { thanksPage, copyrightOf } from '../scripts/build-thanks.mjs';

test('the rows of the copied libraries are the ones their own records give', async () => {
  const { page, built } = await thanksPage();
  assert.equal(page, built, 'run node scripts/build-thanks.mjs');
  assert.equal(copyrightOf('(MIT)\n-----\nCopyright (C) 2008\nA Person\n'), 'Copyright (C) 2008 A Person');
  assert.equal(copyrightOf('x original work Copyright (c) 2015 B & C'), 'Copyright (c) 2015 B & C');
  assert.equal(copyrightOf('Mozilla Public License Version 2.0'), 'no copyright line of its own');
});

const read = async (f) => (await readFile(new URL(`../${f}`, import.meta.url), 'utf8')).replace(/\r/g, '');

test('every adapted project and shipped dependency is thanked, with its own copyright line, and nothing else is', async () => {
  const page = await read('src/ui/settings.html');
  const notices = await read('THIRD-PARTY-NOTICES.md');
  const list = /<ul id="thanks-list"[^>]*>([\s\S]*?)<\/ul>/.exec(page)?.[1] ?? '';
  const rows = [...list.matchAll(/<li><b>([^<]+)<\/b>: ([^,<]+), ([^<]+)<\/li>/g)].map(([, name, licence, line]) => ({ name, licence, line }));
  const adapted = [...notices.slice(notices.indexOf('## Copied or adapted code')).matchAll(/^### ([A-Za-z][\w ]*?) \(/gm)].map((m) => m[1]).filter((n) => n !== 'Libraries shipped as files'); // that heading groups the copied libraries, which are listed from their folders
  const folders = async (dir) => (await readdir(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  const shipped = [...Object.keys(JSON.parse(await read('package.json')).dependencies), 'electron', ...await folders('src/ui/vendor/'), ...await folders('src/vendor/')];
  assert.deepEqual(rows.map((r) => r.name.toLowerCase()).sort(), [...adapted, ...shipped].map((n) => n.toLowerCase()).sort());
  for (const r of rows) assert.ok(notices.replace(/\s+/g, ' ').includes(r.line.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')), `${r.name}: "${r.line}" is in the notices file`);
  assert.match(page, /THIRD-PARTY-NOTICES\.md/);
});
