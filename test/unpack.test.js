import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UnpackError, safeEntryPath, unpackTgz, unpackZip } from '../src/server/unpack.js';
import { makeTgz, makeZip, sha256 } from './helpers-archives.js';

// Unpacking archives safely (plugin installs and Bunny local use it): a path escape, an absolute path, a data stream, a reserved name, a link or a bomb is refused.
const tmp = () => mkdtemp(join(tmpdir(), 'bunny-unpack-'));

test('safeEntryPath: only a plain relative path under the folder', () => {
  assert.equal(safeEntryPath('package/claude.exe', 'package'), 'claude.exe');
  assert.equal(safeEntryPath('a/b/c.txt'), 'a/b/c.txt');
  assert.equal(safeEntryPath('a\\b\\c.txt'), 'a/b/c.txt');
  assert.equal(safeEntryPath('./x/y'), 'x/y');
  for (const bad of ['../x', 'a/../../x', '/abs/x', 'C:/x', 'c:\\x', 'a/b:stream', 'CON', 'a/nul.txt', 'a/com1', 'name.', 'name ', 'a/<b>', '', 'a\0b']) assert.throws(() => safeEntryPath(bad), UnpackError, JSON.stringify(bad));
  assert.throws(() => safeEntryPath('other/x', 'package'), UnpackError);
});

test('unpackZip writes the entries; a path escape, an absolute path, a data stream, a reserved name or a symlink is refused', async () => {
  const dir = await tmp();
  const good = join(dir, 'good.zip');
  await writeFile(good, makeZip([{ name: 'bin/', dir: true }, { name: 'bin/tool.exe', data: 'MZ-exe'.repeat(100) }, { name: 'readme.txt', data: 'hi', store: true }, { name: 'empty.txt', data: '' }]));
  const out = join(dir, 'out'); await mkdir(out);
  const written = await unpackZip(good, out);
  assert.deepEqual(written.sort(), ['bin/tool.exe', 'empty.txt', 'readme.txt']);
  assert.equal(await readFile(join(out, 'bin', 'tool.exe'), 'utf8'), 'MZ-exe'.repeat(100));
  assert.equal(await readFile(join(out, 'readme.txt'), 'utf8'), 'hi');
  for (const [label, entry] of [['escape', { name: '../evil.txt', data: 'x' }], ['absolute', { name: '/evil.txt', data: 'x' }], ['drive', { name: 'C:/evil.txt', data: 'x' }], ['stream', { name: 'a.txt:hidden', data: 'x' }], ['reserved', { name: 'aux', data: 'x' }], ['dot', { name: 'name.', data: 'x' }], ['link', { name: 'lnk', data: 'target', link: true }]]) {
    const f = join(dir, `${label}.zip`); await writeFile(f, makeZip([entry]));
    const o = join(dir, `o-${label}`); await mkdir(o);
    await assert.rejects(() => unpackZip(f, o), UnpackError, label);
    assert.deepEqual(await readdir(o), [], `${label}: nothing written`);
  }
  await assert.rejects(() => unpackZip(good, join(dir, 'limit'), { max: 100 }), /bigger than/, 'an archive bomb stops at the limit');
  await writeFile(join(dir, 'notzip.zip'), 'not a zip'); await assert.rejects(() => unpackZip(join(dir, 'notzip.zip'), out), /not a zip/);
});

test('unpackTgz strips the npm "package/" folder; links, escapes and a bomb are refused', async () => {
  const dir = await tmp();
  const good = join(dir, 'good.tgz');
  await writeFile(good, makeTgz([{ name: 'package/', dir: true }, { name: 'package/claude.exe', data: 'EXE'.repeat(300) }, { name: 'package/sub/readme.md', data: 'x' }]));
  const out = join(dir, 'out'); await mkdir(out);
  const written = await unpackTgz(good, out, { strip: 'package' });
  assert.deepEqual(written.sort(), ['claude.exe', 'sub/readme.md']);
  assert.equal(await readFile(join(out, 'claude.exe'), 'utf8'), 'EXE'.repeat(300));
  for (const [label, entries] of [['escape', [{ name: 'package/../../x', data: 'x' }]], ['symlink', [{ name: 'package/l', type: '2' }]], ['hardlink', [{ name: 'package/h', type: '1' }]], ['outside', [{ name: 'other/x', data: 'x' }]], ['stream', [{ name: 'package/a:b', data: 'x' }]]]) {
    const f = join(dir, `${label}.tgz`); await writeFile(f, makeTgz(entries));
    const o = join(dir, `o-${label}`); await mkdir(o);
    await assert.rejects(() => unpackTgz(f, o, { strip: 'package' }), UnpackError, label);
  }
  await assert.rejects(() => unpackTgz(good, join(dir, 'limit'), { strip: 'package', max: 100 }), /bigger than/);
});

