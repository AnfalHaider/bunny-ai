// Installing a tool: npm cannot fetch from a git address, and what it installed is checked to have come from the public registry, with a lock file or without one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createToolInstaller, runCommand } from '../src/server/toolInstall.js';

const temp = async (t) => { const d = await mkdtemp(join(tmpdir(), 'bunny-src-')); t.after(() => rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return d; };
const there = (p) => stat(p).then(() => true, () => false);

test('npm cannot fetch a dependency named by a git address (the real npm, a repository on this disk)', async (t) => {
  const dir = await temp(t);
  const repo = join(dir, 'dep'); const tool = join(dir, 'tool');
  for (const d of [repo, tool]) await mkdir(d);
  await writeFile(join(repo, 'package.json'), '{"name":"dep","version":"1.0.0"}');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Invented', '-c', 'user.email=invented@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, stdio: 'ignore' });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'one');
  await writeFile(join(tool, 'package.json'), JSON.stringify({ name: 'tool', version: '1.0.0', dependencies: { dep: `git+${pathToFileURL(repo)}` } }));
  await assert.rejects(runCommand('npm', ['install', '--ignore-scripts'], { cwd: tool, home: dir }));
  assert.equal(await there(join(tool, 'node_modules', 'dep')), false);
});

const SHA = 'a'.repeat(40);
const REG = 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz';

/** An installer whose GitHub and npm are stand-ins: `npm` writes what an install would leave in node_modules. */
async function installer(t, { installed, locked = false }) {
  const dataDir = await temp(t);
  const files = { 'package.json': { bin: 'index.js' }, ...(locked ? { 'package-lock.json': { lockfileVersion: 3, packages: { '': {} } } } : {}) };
  const fetchImpl = async (url) => {
    const raw = String(url).split(`${SHA}/`)[1];
    if (String(url).startsWith('https://raw.')) return new Response(JSON.stringify(files[raw]));
    if (String(url).includes('/git/trees/')) return Response.json({ tree: Object.keys(files).map((path) => ({ path, type: 'blob' })) });
    if (String(url).includes('/commits/')) return Response.json({ sha: SHA });
    return Response.json({ default_branch: 'main' });
  };
  const runner = async (program, args, { cwd }) => {
    if (args[0] === 'clone') { await mkdir(args.at(-1), { recursive: true }); await writeFile(join(args.at(-1), 'index.js'), ''); }
    if (program === 'npm') await installed?.(join(cwd, 'node_modules'));
    return SHA;
  };
  const tools = createToolInstaller({ dataDir, mcp: { add: async () => ({ name: 'x' }) }, fetchImpl, runner });
  const other = join(tools.toolsRoot(), 'other-tool');
  await mkdir(other, { recursive: true });
  return { install: () => tools.install({ repo: 'o/r', expectSha: SHA }), target: join(tools.toolsRoot(), 'o-r-aaaaaaa'), other };
}
const wrote = (packages) => async (nm) => { await mkdir(join(nm, 'dep'), { recursive: true }); await writeFile(join(nm, '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages })); };

test('a dependency installed from anywhere else is refused, and only the new folder goes', async (t) => {
  for (const [entry, shown] of [
    [{ resolved: 'https://example.invalid/secret/dep.tgz' }, /example\.invalid/],
    [{ resolved: 'git+ssh://git@github.com/o/r.git#abc' }, /github\.com/],
    [{ link: true, resolved: '../somewhere' }, /link:/],
  ]) {
    for (const locked of [false, true]) {
      const w = await installer(t, { locked, installed: wrote({ 'node_modules/a': { resolved: REG }, 'node_modules/a/node_modules/dep': entry }) });
      await assert.rejects(w.install(), (err) => /installed from addresses other than the public npm registry/.test(err.message) && shown.test(err.message) && !/secret|somewhere/.test(err.message));
      assert.equal(await there(w.target), false);
      assert.equal(await there(w.other), true);
    }
  }
});

test('when what was installed cannot be read, the install is refused', async (t) => {
  for (const installed of [async (nm) => { await mkdir(join(nm, 'dep'), { recursive: true }); }, async (nm) => { await mkdir(nm, { recursive: true }); await writeFile(join(nm, 'dep'), ''); await writeFile(join(nm, '.package-lock.json'), 'not json'); }]) {
    const w = await installer(t, { installed });
    await assert.rejects(w.install(), /could not be checked/);
    assert.equal(await there(w.target), false);
  }
});

test('registry dependencies install, with a lock file and without; so does a tool with none', async (t) => {
  for (const locked of [false, true]) {
    for (const installed of [wrote({ 'node_modules/dep': { resolved: REG }, 'node_modules/dep/node_modules/inside': { inBundle: true } }), undefined, (nm) => mkdir(nm)]) { // the last: an empty node_modules
      const w = await installer(t, { locked, installed });
      assert.match(await w.install(), /^Installed o\/r/);
    }
  }
});
