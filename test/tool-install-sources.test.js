// Installing a tool: the programs do not read the person's npm or git settings, and nothing comes from outside the public npm registry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createToolInstaller, installEnv, runCommand } from '../src/server/toolInstall.js';

const temp = async (t, name) => { const d = await mkdtemp(join(tmpdir(), name)); t.after(() => rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return d; };
const inside = (root, path) => { const rel = relative(root, path); return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel); };

test('the person\'s .npmrc and .gitconfig are not read; proxy settings stay', async (t) => {
  const person = await temp(t, 'bunny-person-');
  const tools = await temp(t, 'bunny-tools-');
  await writeFile(join(person, '.npmrc'), 'init-author-name=invented-marker\n//registry.npmjs.org/:_authToken=made-up\n');
  await writeFile(join(person, '.gitconfig'), '[credential]\n\thelper = made-up-helper\n');
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, HTTPS_PROXY: process.env.HTTPS_PROXY, GIT_CONFIG_COUNT: process.env.GIT_CONFIG_COUNT };
  t.after(() => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  Object.assign(process.env, { HOME: person, USERPROFILE: person, HTTPS_PROXY: 'http://proxy.invalid:8080', GIT_CONFIG_COUNT: '1' });

  const env = installEnv(tools);
  for (const key of ['npm_config_userconfig', 'npm_config_globalconfig', 'GIT_CONFIG_GLOBAL']) assert.ok(inside(tools, env[key]), `${key} is in Bunny's tools folder`);
  for (const key of ['npm_config_userconfig', 'npm_config_globalconfig']) assert.equal(await readFile(env[key], 'utf8'), '', `${key} is empty`);
  assert.equal(await readFile(env.GIT_CONFIG_GLOBAL, 'utf8'), process.platform === 'win32' ? '[http]\n\tsslBackend = schannel\n' : '', 'git\'s file says only which certificate store');
  assert.ok(inside(tools, env.npm_config_cache));
  assert.notEqual(env.npm_config_userconfig, env.npm_config_globalconfig, 'npm refuses one file for both');
  assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
  assert.equal(env.GIT_CONFIG_COUNT, undefined);
  assert.equal(env.HTTPS_PROXY, 'http://proxy.invalid:8080');
  assert.equal(env.HOME, person, 'the variable itself stays');
  // the real npm, asked what it sees: not the person's file (no network)
  const seen = await runCommand('npm', ['config', 'get', 'init-author-name'], { cwd: tools, home: tools });
  assert.doesNotMatch(seen, /invented-marker/);
});

const SHA = 'a'.repeat(40);
const REG = 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz';
const lockOf = (...entries) => ({ lockfileVersion: 3, packages: { '': { name: 'x' }, ...Object.fromEntries(entries.map((e, i) => [`node_modules/p${i}`, e])) } });

/** An installer whose GitHub is invented: package.json and, when given, a lock file. */
function inventedRepo(dataDir, { pkg = {}, lock, lockName = 'package-lock.json' }, runs = []) {
  const files = { 'package.json': { bin: 'index.js', ...pkg }, ...(lock ? { [lockName]: lock } : {}) };
  const fetchImpl = async (url) => {
    const raw = String(url).split(`${SHA}/`)[1];
    if (String(url).startsWith('https://raw.')) return new Response(JSON.stringify(files[raw]));
    if (String(url).includes('/git/trees/')) return Response.json({ tree: Object.keys(files).map((path) => ({ path, type: 'blob' })) });
    if (String(url).includes('/commits/')) return Response.json({ sha: SHA });
    return Response.json({ default_branch: 'main' });
  };
  return createToolInstaller({ dataDir, mcp: { add: async () => ({ name: 'x' }) }, fetchImpl, runner: async (...a) => { runs.push(a); return SHA; } });
}
const REFUSED = /lock file points at addresses other than the public npm registry, so Bunny will not install it/;

test('a lock file with only public registry addresses passes', async (t) => {
  const dir = await temp(t, 'bunny-lock-');
  await inventedRepo(dir, { lock: lockOf({ version: '1.3.0', resolved: REG }) }).inspect('o/r');
});

test('a lock file pointing anywhere else is refused, naming the host only', async (t) => {
  const dir = await temp(t, 'bunny-lock-');
  for (const [entry, shown] of [
    [{ resolved: 'https://example.invalid/secret/path.tgz' }, /example\.invalid/],
    [{ resolved: 'git+ssh://git@github.com/o/r.git#abc' }, /github\.com/],
    [{ resolved: 'file:../somewhere/private' }, /file:/],
    [{ resolved: 'http://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz' }, /registry\.npmjs\.org/],
    [{ link: true, resolved: 'packages/a' }, /link:/],
    [{ version: 'github:o/r' }, /github:/],
  ]) {
    for (const lockName of ['package-lock.json', 'npm-shrinkwrap.json']) {
      await assert.rejects(inventedRepo(dir, { lock: lockOf({ resolved: REG }, entry), lockName }).inspect('o/r'), (err) => REFUSED.test(err.message) && shown.test(err.message) && !/secret|private|path\.tgz|somewhere/.test(err.message), JSON.stringify(entry));
    }
  }
  const v1 = { lockfileVersion: 1, dependencies: { a: { version: '1.0.0', resolved: REG, dependencies: { b: { version: 'git+https://example.invalid/b.git' } } } } };
  await assert.rejects(inventedRepo(dir, { lock: v1 }).inspect('o/r'), REFUSED);
});

test('package.json may name only versions, ranges, tags and npm: aliases', async (t) => {
  const dir = await temp(t, 'bunny-lock-');
  await inventedRepo(dir, { pkg: { dependencies: { a: '^1.2.0 || 2.x', b: 'latest', c: 'npm:@scope/name@~1.0.0', d: '>=1 <2', e: '*' }, overrides: { a: '$a' } } }).inspect('o/r');
  for (const spec of ['github:owner/repo', 'owner/repo', 'git+https://example.invalid/r.git', 'https://example.invalid/r.tgz', 'file:../x', 'link:../x', 'workspace:*', '../x', '..', 'local.tgz', 'user/repo', 'git+https://x/y', 'http://x/a.tgz', 'x.tgz', '']) {
    for (const pkg of [{ dependencies: { a: spec } }, { devDependencies: { a: spec } }, { overrides: { b: { a: spec } } }]) {
      await assert.rejects(inventedRepo(dir, { pkg }).inspect('o/r'), /points at addresses other than the public npm registry/, spec);
    }
  }
  await assert.rejects(inventedRepo(dir, { pkg: { workspaces: ['packages/*'] } }).inspect('o/r'), /public npm registry/);
});

test('a refused repository is never cloned; yarn.lock and a committed node_modules are removed before npm runs', async (t) => {
  const dir = await temp(t, 'bunny-lock-');
  const runs = [];
  await assert.rejects(inventedRepo(dir, { pkg: { dependencies: { a: 'owner/repo' } } }, runs).install({ repo: 'o/r', expectSha: SHA }), /public npm registry/);
  assert.equal(runs.length, 0);
  const left = {};
  const installer = inventedRepo(dir, {});
  const good = createToolInstaller({ dataDir: dir, mcp: { add: async () => ({ name: 'x' }) }, fetchImpl: async (url) => {
    if (String(url).startsWith('https://raw.')) return new Response('{"bin":"index.js"}');
    if (String(url).includes('/git/trees/')) return Response.json({ tree: [{ path: 'package.json', type: 'blob' }] });
    if (String(url).includes('/commits/')) return Response.json({ sha: SHA });
    return Response.json({ default_branch: 'main' });
  }, runner: async (file, args, { cwd, home }) => {
    assert.equal(home, installer.toolsRoot());
    if (args[0] === 'clone') { const target = args.at(-1); await mkdir(join(target, 'node_modules', 'x'), { recursive: true }); await writeFile(join(target, 'yarn.lock'), 'x'); await writeFile(join(target, 'index.js'), ''); }
    if (file === 'npm') for (const name of ['yarn.lock', join('node_modules', 'x')]) left[name] = await readFile(join(cwd, name)).then(() => true, (e) => e.code !== 'ENOENT');
    return SHA;
  } });
  await good.install({ repo: 'o/r', expectSha: SHA });
  assert.deepEqual(Object.values(left), [false, false]);
});

test('a lock file that is too long or not answered is refused', async (t) => {
  const dir = await temp(t, 'bunny-lock-');
  await assert.rejects(inventedRepo(dir, { lock: { ...lockOf(), pad: 'x'.repeat(6 << 20) } }).inspect('o/r'), /larger than Bunny reads/);
  const installer = createToolInstaller({ dataDir: dir, mcp: {}, fetchImpl: async (url) => {
    if (String(url).endsWith('package-lock.json') && String(url).startsWith('https://raw.')) return new Response('no', { status: 500 });
    if (String(url).startsWith('https://raw.')) return new Response('{"bin":"index.js"}');
    if (String(url).includes('/git/trees/')) return Response.json({ tree: [{ path: 'package.json', type: 'blob' }, { path: 'package-lock.json', type: 'blob' }] });
    if (String(url).includes('/commits/')) return Response.json({ sha: SHA });
    return Response.json({ default_branch: 'main' });
  } });
  await assert.rejects(installer.inspect('o/r'), /could not be read \(GitHub answered 500\)/);
});

test('the settings folder is never taken for a tool', async (t) => {
  const installer = inventedRepo(await temp(t, 'bunny-lock-'), {});
  assert.throws(() => installer.folderOf({ source: { folder: '.programs' } }), /not inside Bunny AI's tools folder/);
});
