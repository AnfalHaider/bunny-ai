/** The credits file is shipped with every installed copy and names each project the source says it adapted code from. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const CREDIT = /(?:[Aa]dapted|[Cc]opied) from ([A-Z][\w.-]*(?: [A-Z][\w.-]*)*)(?: \(|, )[^\n]*?commit/g;

test('the packaged file list holds the credits file', async () => {
  const { build } = JSON.parse(await readFile(`${root}package.json`, 'utf8'));
  assert.ok(build.files.includes('THIRD-PARTY-NOTICES.md'));
});

test('every project named in a source credit line is in the credits file', async () => {
  const notices = await readFile(`${root}THIRD-PARTY-NOTICES.md`, 'utf8');
  const named = new Map();
  for (const dir of ['src', 'electron']) {
    for (const file of await readdir(root + dir, { recursive: true })) {
      if (!/\.(c|m)?js$/.test(file)) continue;
      for (const [, name] of (await readFile(`${root}${dir}/${file}`, 'utf8')).matchAll(CREDIT)) named.set(name, `${dir}/${file}`);
    }
  }
  assert.ok(named.size > 0, 'no credit line was found: the pattern no longer matches them');
  for (const [name, file] of named) assert.ok(notices.includes(name), `${name}, credited in ${file}, is not in THIRD-PARTY-NOTICES.md`);
});

test('every package that ships with Bunny has an entry, so a new one cannot ship without it', async () => {
  const notices = await readFile(`${root}THIRD-PARTY-NOTICES.md`, 'utf8');
  const { packages } = JSON.parse(await readFile(`${root}package-lock.json`, 'utf8'));
  const shipped = Object.entries(packages).filter(([at, p]) => at && !p.dev).map(([at, p]) => [at.split('node_modules/').pop(), p.version]);
  assert.ok(shipped.length > 10);
  for (const [name, version] of shipped) assert.ok(notices.includes(`${name} ${version}`), `${name} ${version} is not in THIRD-PARTY-NOTICES.md`);
});
