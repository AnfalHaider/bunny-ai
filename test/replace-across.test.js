/** Replace across files, the two halves under the card: a preview that only reads, and an apply that writes exactly what was listed. Invented files only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { findAll } from '../src/server/replace.js';

async function world(t, files, opts = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-across-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [name, body] of Object.entries(files)) { await mkdir(join(dir, name, '..'), { recursive: true }); await writeFile(join(dir, name), body); }
  return { dir, ws: createWorkspace(dir, opts), bytes: (n) => readFile(join(dir, n)) };
}
const listed = (p) => p.files.map((f) => `${f.path}:${f.count}`);

test('matches do not overlap, and a line break finds LF and CRLF alike', () => {
  assert.deepEqual(findAll('aaaa', 'aa').map((m) => m.start), [0, 2]);
  assert.equal(findAll('a\r\nb a\nb', 'a\nb').length, 2);
  assert.equal(findAll('a.b axb', 'a.b').length, 1, 'plain text, not a pattern');
  assert.equal(findAll('Name name', 'name').length, 1, 'case matters');
});

test('the preview counts per file and writes nothing; only narrows by name', async (t) => {
  const w = await world(t, { 'a.js': 'old old\n', 'src/b.js': 'old\n', 'c.txt': 'old\n', 'none.js': 'x\n' });
  const p = await w.ws.previewReplace({ find: 'old', replace: 'new' });
  assert.deepEqual(listed(p).sort(), ['a.js:2', 'c.txt:1', 'src/b.js:1']);
  assert.equal(p.total, 4);
  assert.equal((await w.bytes('a.js')).toString(), 'old old\n');
  assert.deepEqual(listed(await w.ws.previewReplace({ find: 'old', replace: 'new', only: '*.js' })).sort(), ['a.js:2', 'src/b.js:1']);
});

test('apply keeps each file\'s encoding, mark and line endings', async (t) => {
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('old\r\nsame\r\n', 'utf16le')]);
  const w = await world(t, { 'bom.txt': '\uFEFFold\r\nkeep\r\nold\r\n', 'wide.txt': utf16 });
  const r = await w.ws.applyReplace(await w.ws.previewReplace({ find: 'old', replace: 'new\nline' }));
  assert.deepEqual(r.skipped, []);
  assert.equal((await w.bytes('bom.txt')).toString(), '\uFEFFnew\r\nline\r\nkeep\r\nnew\r\nline\r\n');
  assert.deepEqual(await w.bytes('wide.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('new\r\nline\r\nsame\r\n', 'utf16le')]));
});

test('what must not be touched is not touched, and is named where it matters', async (t) => {
  const latin = Buffer.from([0x6f, 0x6c, 0x64, 0x20, 0xe9, 0x0a]);
  const w = await world(t, { 'latin.txt': latin, 'bin.dat': Buffer.from('old\0old'), '.env': 'old\n', '.claude/s.json': 'old\n', 'node_modules/m.js': 'old\n', '.git/config': 'old\n', 'other.txt': 'old\n', 'big.log': `old${'x'.repeat(5 * 1024 * 1024)}`, 'closed.txt': 'old\n' });
  await link(join(w.dir, 'other.txt'), join(w.dir, 'second-name.txt'));
  const p = await w.ws.previewReplace({ find: 'old', replace: 'new' }, { allows: (rel) => (rel === 'closed.txt' ? 'closed' : null) });
  assert.deepEqual(listed(p), []);
  assert.deepEqual(p.skipped.map((s) => s.path).sort(), ['big.log', 'latin.txt', 'other.txt', 'second-name.txt']);
  assert.deepEqual([p.sensitive, p.closed], [2, 1]);
  await w.ws.applyReplace(p);
  assert.deepEqual(await w.bytes('latin.txt'), latin);
});

test('a file changed after the preview is skipped and named; a failed undo copy means no write', async (t) => {
  let fail = false;
  const w = await world(t, { 'a.txt': 'old\n', 'b.txt': 'old\n', 'c.txt': 'old\n' }, { beforeWrite: async (abs) => { if (fail && abs.endsWith('b.txt')) throw new Error('disk full'); } });
  const p = await w.ws.previewReplace({ find: 'old', replace: 'new' });
  await writeFile(join(w.dir, 'a.txt'), 'old old\n');
  fail = true;
  const r = await w.ws.applyReplace(p);
  assert.deepEqual(r.changed.map((f) => f.path), ['c.txt']);
  assert.deepEqual(r.skipped.map((s) => `${s.path}: ${s.why}`).sort(), ['a.txt: changed since the list was made', 'b.txt: no undo copy could be kept']);
  assert.equal((await w.bytes('b.txt')).toString(), 'old\n');
});

test('an empty or unchanged find is refused, and more than the caps changes nothing', async (t) => {
  const w = await world(t, Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`f${i}.txt`, 'old\n'])));
  await assert.rejects(w.ws.previewReplace({ find: '', replace: 'x' }), /needs the text to find/);
  await assert.rejects(w.ws.previewReplace({ find: 'a', replace: 'a' }), /the same/);
  await assert.rejects(w.ws.previewReplace({ find: 'old', replace: 'new' }), /more than Bunny does at once/);
});

test('sensitive and closed files are never read or named: the answer is the same whether or not they hold the text', async (t) => {
  const answer = async (inside) => {
    const w = await world(t, { 'a.txt': 'old\n', '.env': inside, 'id_rsa': inside, 'keys/server.pem': inside, '.claude/s.json': inside, 'shut.txt': inside });
    return w.ws.previewReplace({ find: 'guess', replace: 'x' }, { allows: (rel) => (rel === 'shut.txt' ? 'closed' : null) });
  };
  const holds = await answer('guess\n');
  const not = await answer('other\n');
  assert.deepEqual(holds, not);
  assert.equal(holds.sensitive, 4);
  assert.equal(holds.closed, 1);
  assert.deepEqual(holds.skipped, []);
  assert.doesNotMatch(JSON.stringify(holds), /env|id_rsa|pem|shut/);
});

test('a file outside the folder is not looked for', async (t) => {
  const w = await world(t, { 'in/a.txt': 'x', 'out.txt': 'x' });
  const ws = createWorkspace(join(w.dir, 'in'));
  assert.equal(await ws.holdsFile('a.txt'), true);
  assert.equal(await ws.holdsFile('../out.txt'), false);
  assert.equal(await ws.holdsFile(join(w.dir, 'out.txt')), false);
});

test('the rules are asked about the real path too', async (t) => {
  const w = await world(t, { 'sub/a.txt': 'old\n' });
  const asked = [];
  await w.ws.previewReplace({ find: 'old', replace: 'new' }, { allows: (rel, real) => { asked.push([rel, real]); return null; } });
  assert.deepEqual(asked, [['sub/a.txt', 'sub/a.txt']]);
});

test('a link to a folder outside is not followed', async (t) => {
  const { symlink } = await import('node:fs/promises');
  const w = await world(t, { 'in/a.txt': 'old\n', 'away/b.txt': 'old\n' });
  await symlink(join(w.dir, 'away'), join(w.dir, 'in', 'jump'), 'junction');
  const ws = createWorkspace(join(w.dir, 'in'));
  const p = await ws.previewReplace({ find: 'old', replace: 'new' });
  assert.deepEqual(listed(p), ['a.txt:1']);
  await ws.applyReplace(p);
  assert.equal((await w.bytes('away/b.txt')).toString(), 'old\n');
});

test('a binary file is left alone, and a UTF-16 file with a mark keeps its encoding', async (t) => {
  const wide = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const unmarked = Buffer.from('old\r\n', 'utf16le');
  const w = await world(t, { 'b.bin': Buffer.from('old\0old'), 'u.txt': unmarked, 'w.txt': wide('old\r\n') });
  const p = await w.ws.previewReplace({ find: 'old', replace: 'new' });
  assert.deepEqual(listed(p), ['w.txt:1']);
  await w.ws.applyReplace(p);
  assert.deepEqual(await w.bytes('w.txt'), wide('new\r\n'));
  assert.equal((await w.bytes('b.bin')).toString(), 'old\0old');
  assert.deepEqual(await w.bytes('u.txt'), unmarked);
  assert.deepEqual([p.notText, p.skipped.length], [2, 0], 'counted on their own, not as left out');
});
