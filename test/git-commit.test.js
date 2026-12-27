/**
 * F3: Commit in the Changes tab, on real temporary repositories. Hooks never run, a project's own file programs refuse the commit, only the ticked files of Bunny's list
 * are committed (what the person had staged stays staged), paths outside the list commit nothing, a changed HEAD gives "look again".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorktrees } from '../src/server/worktrees.js';
import { createGitCommit } from '../src/server/gitCommit.js';
import { isSecretPath } from '../src/server/harness/limits.js';

process.env.GIT_CONFIG_GLOBAL = join(tmpdir(), 'bunny-f3-no-global.cfg'); process.env.GIT_CONFIG_NOSYSTEM = '1'; // no identity from this computer's own settings
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(cwd, '..', 'none.cfg'), GIT_CONFIG_NOSYSTEM: '1' } }).trim();
function repo(t, { identity = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-f3-'));
  const dir = join(root, 'proj'); mkdirSync(dir);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  sh(dir, 'init', '-q', '-b', 'main');
  if (identity) { sh(dir, 'config', 'user.name', 'Pat'); sh(dir, 'config', 'user.email', 'pat@example.test'); }
  writeFileSync(join(dir, 'a.txt'), 'a1\n'); writeFileSync(join(dir, 'b.txt'), 'b1\n');
  sh(dir, 'add', '-A'); sh(dir, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', 'first');
  const data = join(root, 'data'); mkdirSync(data);
  const w = createWorktrees({ dataDir: data });
  const gc = createGitCommit({ git: w.git, filterDrivers: w.filterDrivers, isSecretPath });
  return { dir, gc, root };
}
const log = (dir) => sh(dir, 'log', '--format=%s').split('\n');

test('only the ticked files are committed; a file the person had staged stays staged and out of the commit', async (t) => {
  const { dir, gc } = repo(t);
  writeFileSync(join(dir, 'a.txt'), 'a2\n'); writeFileSync(join(dir, 'b.txt'), 'b2\n'); writeFileSync(join(dir, 'c.txt'), 'c1\n');
  sh(dir, 'add', 'b.txt'); // the person's own staging
  const look = await gc.inspect({ folder: dir, listed: ['a.txt', 'c.txt'] });
  assert.deepEqual(look.files.map((f) => f.path).sort(), ['a.txt', 'c.txt']);
  assert.equal(look.others, 1, 'b.txt is changed but not in Bunny\'s list: counted, not listed');
  const done = await gc.commit({ folder: dir, listed: ['a.txt', 'c.txt'], message: 'Two files', files: ['a.txt', 'c.txt'], head: look.head });
  assert.equal(done.count, 2); assert.equal(done.branch, 'main');
  assert.equal(log(dir)[0], 'Two files');
  assert.match(sh(dir, 'diff', '--cached', '--name-only'), /^b\.txt$/, 'b.txt stays staged');
  assert.equal(sh(dir, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort().join(','), 'a.txt,c.txt');
});

test('hooks never run: pre-commit, commit-msg and post-commit marker hooks', async (t) => {
  const { dir, gc } = repo(t);
  for (const h of ['pre-commit', 'commit-msg', 'post-commit']) { const p = join(dir, '.git', 'hooks', h); writeFileSync(p, `#!/bin/sh\necho ran > "${join(dir, h + '.marker').split('\\').join('/')}"\n`); try { chmodSync(p, 0o755); } catch { /* windows */ } }
  writeFileSync(join(dir, 'a.txt'), 'a2\n');
  const look = await gc.inspect({ folder: dir, listed: ['a.txt'] });
  await gc.commit({ folder: dir, listed: ['a.txt'], message: 'm', files: ['a.txt'], head: look.head });
  for (const h of ['pre-commit', 'commit-msg', 'post-commit']) assert.equal(existsSync(join(dir, `${h}.marker`)), false, h);
});

test('a project that runs its own programs on files is refused before any other git call', async (t) => {
  const { dir, root } = repo(t);
  sh(dir, 'config', 'filter.x.clean', 'cat'); writeFileSync(join(dir, 'a.txt'), 'a2\n');
  const calls = [];
  const w = createWorktrees({ dataDir: join(root, 'data') });
  const gc = createGitCommit({ git: (args, o) => { calls.push(args); return w.git(args, o); }, filterDrivers: w.filterDrivers, isSecretPath });
  await assert.rejects(() => gc.inspect({ folder: dir, listed: ['a.txt'] }), /runs its own programs/);
  assert.equal(calls.some((a) => a.includes('status')), false, 'no status was asked');
});

test('paths outside the list, "..", a glob and a changed head commit nothing', async (t) => {
  const { dir, gc } = repo(t);
  writeFileSync(join(dir, 'a.txt'), 'a2\n'); writeFileSync(join(dir, 'b.txt'), 'b2\n');
  const look = await gc.inspect({ folder: dir, listed: ['a.txt'] });
  for (const files of [['b.txt'], ['../x'], [':(glob)*'], ['*'], ['a.txt', 'b.txt']]) {
    await assert.rejects(() => gc.commit({ folder: dir, listed: ['a.txt'], message: 'm', files, head: look.head }), /Look again/);
  }
  writeFileSync(join(dir, 'z.txt'), 'z\n'); sh(dir, 'add', 'z.txt'); sh(dir, 'commit', '-q', '-m', 'moved on');
  await assert.rejects(() => gc.commit({ folder: dir, listed: ['a.txt'], message: 'm', files: ['a.txt'], head: look.head }), /Look again/);
  assert.equal(log(dir)[0], 'moved on');
});

test('message rules, no identity, and an identity given for one commit is saved nowhere', async (t) => {
  const { dir, gc } = repo(t, { identity: false });
  writeFileSync(join(dir, 'a.txt'), 'a2\n');
  const look = await gc.inspect({ folder: dir, listed: ['a.txt'] });
  assert.equal(look.needsIdentity, true);
  const base = { folder: dir, listed: ['a.txt'], files: ['a.txt'], head: look.head };
  await assert.rejects(() => gc.commit({ ...base, message: '   ' }), /Write a message/);
  await assert.rejects(() => gc.commit({ ...base, message: 'x'.repeat(9000), name: 'P', email: 'p@x.test' }), /too long/);
  await assert.rejects(() => gc.commit({ ...base, message: 'x' }), /name and email/);
  await assert.rejects(() => gc.commit({ ...base, message: 'x', name: 'P\nQ', email: 'p@x.test' }), /line breaks/);
  const done = await gc.commit({ ...base, message: '-n starts with a dash\nsecond line', name: 'Pat', email: 'pat@example.test' });
  assert.equal(done.count, 1);
  assert.match(log(dir)[0], /^-n starts with a dash/);
  assert.equal(readFileSync(join(dir, '.git', 'config'), 'utf8').includes('Pat'), false, 'no identity was written to the config');
});

test('a merge in progress, a detached head and "not a repository" are refused; a secrets file is flagged', async (t) => {
  const { dir, gc, root } = repo(t);
  writeFileSync(join(dir, '.env'), 'KEY=1\n'); writeFileSync(join(dir, 'a.txt'), 'a2\n');
  const look = await gc.inspect({ folder: dir, listed: ['.env', 'a.txt'] });
  assert.equal(look.files.find((f) => f.path === '.env').secret, true);
  writeFileSync(join(dir, '.git', 'MERGE_HEAD'), `${sh(dir, 'rev-parse', 'HEAD')}\n`);
  await assert.rejects(() => gc.inspect({ folder: dir, listed: ['a.txt'] }), /in progress/);
  rmSync(join(dir, '.git', 'MERGE_HEAD'));
  sh(dir, 'checkout', '-q', '--detach');
  await assert.rejects(() => gc.inspect({ folder: dir, listed: ['a.txt'] }), /detached/);
  const plain = join(root, 'plain'); mkdirSync(plain);
  await assert.rejects(() => gc.inspect({ folder: plain, listed: [] }), /not in a git repository/);
});

test('a .git file pointing at a network folder or an unrelated folder is refused', async (t) => {
  const { dir, gc, root } = repo(t);
  const other = join(root, 'other'); mkdirSync(other);
  for (const target of ['//server/share/x.git', '\\\\server\\share\\x.git', join(dir, '.git')]) {
    writeFileSync(join(other, '.git'), `gitdir: ${target}\n`);
    await assert.rejects(() => gc.inspect({ folder: other, listed: [] }), /not a git repository Bunny can commit in/);
  }
});

test('a file inside a nested repository is left out (the dialog still works); an ignored file with a non-ASCII name is listed', async (t) => {
  const { dir, gc } = repo(t);
  mkdirSync(join(dir, 'inner')); sh(join(dir, 'inner'), 'init', '-q'); writeFileSync(join(dir, 'inner', 'x.txt'), 'x\n');
  writeFileSync(join(dir, '.gitignore'), '*.log\n'); sh(dir, 'add', '.gitignore'); sh(dir, 'commit', '-q', '-m', 'ignore');
  writeFileSync(join(dir, 'ڈیٹا.log'), 'ignored\n'); writeFileSync(join(dir, 'a.txt'), 'a2\n');
  const look = await gc.inspect({ folder: dir, listed: ['inner/x.txt', 'ڈیٹا.log', 'a.txt'] });
  assert.deepEqual(look.files.map((f) => f.path).sort(), ['a.txt', 'ڈیٹا.log'].sort());
  assert.equal(look.files.find((f) => f.path === 'ڈیٹا.log').ignored, true);
  await assert.rejects(() => gc.commit({ folder: dir, listed: ['inner/x.txt', 'a.txt'], message: 'm', files: ['inner/x.txt'], head: look.head }), /Look again|changed/);
});

test('a chat with its own copy commits in the copy, on the copy\'s branch, and the project\'s branch is untouched', async (t) => {
  const { dir, root } = repo(t);
  const data = join(root, 'data');
  const w = createWorktrees({ dataDir: data });
  const gc = createGitCommit({ git: w.git, filterDrivers: w.filterDrivers, isSecretPath });
  for (const h of ['pre-commit', 'post-commit']) { const hp = join(dir, '.git', 'hooks', h); writeFileSync(hp, `#!/bin/sh\necho ran > "${join(root, h + '.marker').split('\\').join('/')}"\n`); try { chmodSync(hp, 0o755); } catch { /* windows */ } }
  const made = await w.create({ sessionId: '11111111-2222-3333-4444-555555555555', folder: dir, prefix: 'bunny/', title: 'Copy chat' });
  const copy = made.path ?? made.folder ?? made.worktree?.path;
  assert.ok(copy, 'the copy has a folder');
  writeFileSync(join(copy, 'a.txt'), 'a in the copy\n');
  const look = await gc.inspect({ folder: copy, listed: ['a.txt'], copyRepo: dir });
  assert.match(look.branch, /^bunny\//);
  const done = await gc.commit({ folder: copy, listed: ['a.txt'], copyRepo: dir, message: 'In the copy', files: ['a.txt'], head: look.head });
  assert.equal(done.branch, look.branch);
  assert.equal(sh(dir, 'log', '--format=%s', '-1', 'main'), 'first', 'the project\'s own branch did not move');
  assert.equal(sh(dir, 'log', '--format=%s', '-1', look.branch), 'In the copy');
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'a1\n', 'the project folder is untouched');
  for (const h of ['pre-commit', 'post-commit']) assert.equal(existsSync(join(root, `${h}.marker`)), false, `${h} never ran in either repository`);
});

test('a held index.lock is refused and nothing is written', async (t) => {
  const { dir, gc } = repo(t);
  writeFileSync(join(dir, 'a.txt'), 'a2\n');
  const look = await gc.inspect({ folder: dir, listed: ['a.txt'] });
  writeFileSync(join(dir, '.git', 'index.lock'), '');
  await assert.rejects(() => gc.commit({ folder: dir, listed: ['a.txt'], message: 'm', files: ['a.txt'], head: look.head }), /busy|index\.lock/);
  assert.equal(log(dir)[0], 'first');
  assert.equal(sh(dir, 'diff', '--cached', '--name-only'), '', 'nothing was staged');
});

test('a repository folder with a commondir file, or borrowing objects from a network folder, is refused', async (t) => {
  const { dir, gc } = repo(t);
  writeFileSync(join(dir, '.git', 'commondir'), '../other\n');
  await assert.rejects(() => gc.inspect({ folder: dir, listed: [] }), /not a git repository Bunny can commit in/);
  rmSync(join(dir, '.git', 'commondir'));
  mkdirSync(join(dir, '.git', 'objects', 'info'), { recursive: true });
  writeFileSync(join(dir, '.git', 'objects', 'info', 'alternates'), '//server/share/objects\n');
  await assert.rejects(() => gc.inspect({ folder: dir, listed: [] }), /not a git repository Bunny can commit in/);
});
