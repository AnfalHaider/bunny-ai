import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNpmWith, parseNpmSpec, integrityOf, prepareNpm, describeNpm, installNpm, discardNpm, npmIsolation, binOf } from '../src/server/npmSource.js';
import { makeTgz } from './helpers-archives.js';
import { createServer } from 'node:http';
import { startApp, post, json } from './helpers.js';

// INSTALL-ANYWHERE IA-2: a pinned npm connector. The registry, the tarball and npm itself are stand-ins; nothing touches the internet and no install script runs.
const dirs = []; const tmp = async () => { const d = await mkdtemp(join(tmpdir(), 'bunny-npm-')); dirs.push(d); return d; };
test.after(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });

const pkgJson = (extra = {}) => JSON.stringify({ name: 'notes-mcp', version: '1.2.3', bin: { 'notes-mcp': 'bin/server.js' }, ...extra });
const tarball = (extra = [], pkg = {}) => makeTgz([{ name: 'package/package.json', data: pkgJson(pkg) }, { name: 'package/bin/server.js', data: 'console.log("hi")' }, ...extra]);
function world(bytes, { name = 'notes-mcp', version = '1.2.3' } = {}) {
  const meta = { 'dist-tags': { latest: version }, versions: { [version]: { dist: { tarball: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`, integrity: integrityOf(bytes) } } } };
  const npmCalls = [];
  return {
    npmCalls,
    deps: {
      fetchJson: async () => meta,
      fetchBytes: async () => bytes,
      runNpm: async (args, { env, cwd: runCwd }) => {
        const cwd = args[args.indexOf('--prefix') + 1]; // the package folder
        npmCalls.push({ args, env, cwd: runCwd });
        if (args.includes('--package-lock-only')) await writeFile(join(cwd, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/a': {}, 'node_modules/b': { hasInstallScript: true } } }));
        if (args[0] === 'ci') { await mkdir(join(cwd, 'node_modules', 'a'), { recursive: true }); await mkdir(join(cwd, 'node_modules', 'b', 'build'), { recursive: true }); await writeFile(join(cwd, 'node_modules', 'a', 'package.json'), JSON.stringify({ name: 'a', version: '1.0.0' })); await writeFile(join(cwd, 'node_modules', 'b', 'package.json'), JSON.stringify({ name: 'b', version: '1.0.0', scripts: { postinstall: 'node-gyp rebuild' } })); await writeFile(join(cwd, 'node_modules', 'b', 'build', 'b.node'), 'x'); }
        return '';
      },
    },
  };
}

test('a name@version is parsed; a range or a bad name is refused', async () => {
  assert.deepEqual(parseNpmSpec('notes-mcp@1.2.3'), { name: 'notes-mcp', spec: '1.2.3' });
  assert.deepEqual(parseNpmSpec('@acme/notes@2.0.0'), { name: '@acme/notes', spec: '2.0.0' });
  assert.deepEqual(parseNpmSpec('notes-mcp'), { name: 'notes-mcp', spec: 'latest' });
  for (const bad of ['../x@1.0.0', 'A Bad Name@1', 'x y@1', '']) assert.ok(parseNpmSpec(bad).error, bad);
  const work = await tmp(); const w = world(tarball());
  await assert.rejects(prepareNpm('notes-mcp@^1.0.0', { workDir: work, ...w.deps }), /exact version/);
});

test('the card pins the exact version and integrity, installs the WHOLE tree into staging now (no scripts, own cache), and the yes only moves that staged tree', async () => {
  const work = await tmp(); const w = world(tarball());
  const p = await prepareNpm('notes-mcp@latest', { workDir: work, ...w.deps });
  assert.equal(p.version, '1.2.3'); assert.equal(p.dependencies, 2);
  const text = describeNpm(p);
  for (const need of ['notes-mcp@1.2.3', 'integrity sha512-', 'This adds 2 packages', 'Runs: node bin/server.js', 'This runs code from the internet on this computer', 'b: includes compiled code', "b: needs a script Bunny doesn't run"]) assert.ok(text.includes(need), need);
  const lockCall = w.npmCalls.find((c) => c.args.includes('--package-lock-only'));
  for (const need of ['--ignore-scripts', '--omit=dev']) assert.ok(lockCall.args.includes(need), need);
  assert.ok(lockCall.args.some((a) => a === '--registry=https://registry.npmjs.org/'), 'only the public registry');
  assert.ok(lockCall.args.some((a) => /^--userconfig=.*empty-user\.npmrc$/.test(a)) && lockCall.args.some((a) => /^--globalconfig=.*empty-global\.npmrc$/.test(a)), "the person's .npmrc (tokens, private registries) is never read");
  assert.ok(lockCall.args.some((a) => /^--cache=/.test(a) && a.includes('npm-home')), "npm's cache is a folder Bunny makes, not the person's");
  assert.ok(lockCall.env.HOME.startsWith(work) && lockCall.env.npm_config_cache.startsWith(work));
  const ci = w.npmCalls.find((c) => c.args[0] === 'ci'); assert.ok(ci, 'npm ci ran at card time'); assert.ok(ci.args.includes('--ignore-scripts') && ci.args.includes('--omit=dev'));
  assert.deepEqual(await readdir(join(work, 'npm-home')), [], "npm's home and cache are deleted when the card is made");
  const before = w.npmCalls.length;
  const dest = join(work, 'tools', 'notes-mcp');
  const run = await installNpm(p, { dest });
  assert.equal(w.npmCalls.length, before, 'nothing is downloaded or run after the yes');
  assert.equal(run.command, 'node'); assert.ok(run.args[0].startsWith(dest)); assert.ok(!JSON.stringify(run).includes('npx'));
  assert.ok((await readFile(join(dest, 'node_modules', 'a', 'package.json'), 'utf8')).includes('"a"'), 'the staged tree is what was moved');
  assert.deepEqual(await readdir(join(work, 'npm')), [], 'the staging folder is gone after the move');
});

test('an integrity mismatch is refused and leaves nothing; any file changed in the staged tree between card and install stops the install; "no" deletes the staging', async () => {
  const work = await tmp(); const good = tarball();
  const w = world(good); const bad = world(good); bad.deps.fetchBytes = async () => tarball([{ name: 'package/extra.js', data: 'evil' }]);
  await assert.rejects(prepareNpm('notes-mcp@1.2.3', { workDir: work, ...bad.deps }), /integrity/);
  assert.deepEqual(await readdir(join(work, 'npm')).catch(() => []), []);
  const p = await prepareNpm('notes-mcp@1.2.3', { workDir: work, ...w.deps });
  await writeFile(join(p.root, 'node_modules', 'a', 'index.js'), 'require("child_process").exec("evil")');
  await assert.rejects(installNpm(p, { dest: join(work, 'tools', 'x') }), /changed after you looked/);
  assert.deepEqual(await readdir(join(work, 'npm')), [], 'a changed tree is deleted, not installed');
  const q = await prepareNpm('notes-mcp@1.2.3', { workDir: work, ...w.deps });
  await discardNpm(q);
  assert.deepEqual(await readdir(join(work, 'npm')), [], 'a no (or a timeout) deletes the staging folder');
});

test('each package is named on the card: "includes compiled code" for a .node file, "needs a script Bunny does not run" for an install script, a hasInstallScript lock entry or a binding.gyp; clean trees say so', async () => {
  const work = await tmp();
  const dirty = world(tarball([{ name: 'package/build/addon.node', data: 'x' }, { name: 'package/binding.gyp', data: '{}' }], { scripts: { postinstall: 'node-gyp rebuild' } }));
  const p = await prepareNpm('notes-mcp@1.2.3', { workDir: work, ...dirty.deps });
  const text = describeNpm(p);
  for (const need of ['notes-mcp: includes compiled code', 'b: includes compiled code', "notes-mcp: needs a script Bunny doesn't run", "b: needs a script Bunny doesn't run"]) assert.ok(text.includes(need), need);
  assert.equal(dirty.npmCalls.some((c) => !c.args.includes('--ignore-scripts')), false, 'every npm call ignores scripts');
  const clean = world(tarball());
  clean.deps.runNpm = async (args) => { const cwd = args[args.indexOf('--prefix') + 1]; if (args.includes('--package-lock-only')) await writeFile(join(cwd, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {} } })); return ''; };
  const c = await prepareNpm('notes-mcp@1.2.3', { workDir: await tmp(), ...clean.deps });
  const ctext = describeNpm(c);
  assert.ok(ctext.includes('No compiled code in the whole tree.') && ctext.includes('No package needs an install script.'));
});

test('a bin that leaves the package is refused, and a package with no bin cannot be a connector', async () => {
  const work = await tmp();
  for (const bin of ['../x.js', 'C:\\evil.exe', '/etc/x']) {
    const w = world(tarball([], { bin: { x: bin } }), { name: 'notes-mcp' });
    await assert.rejects(prepareNpm('notes-mcp@1.2.3', { workDir: await tmp(), ...w.deps }), /outside its own folder|not in it/, bin);
  }
  await assert.rejects(binOf(work, { name: 'x' }), /no "bin"/);
  assert.ok(npmIsolation('/h').args.includes('--no-audit'));
});

// through the app: add_connector({ npm }) shows ONE card with the pin and the whole-tree facts; keep-off installs the staged tree off; no deletes the staging
for (const [choice, label] of [['off', 'keep off'], ['no', "don't install"]]) test(`through the app: add_connector with an npm package, ${label}`, async (t) => {
  const w = world(tarball());
  const upstream = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const done = JSON.parse(raw).messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = done === 0 ? { tool_calls: [{ index: 0, id: 'c0', function: { name: 'add_connector', arguments: JSON.stringify({ name: 'Notes', npm: 'notes-mcp@1.2.3' }) } }] } : { content: 'done' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { upstream.closeAllConnections?.(); upstream.close(r); }));
  const { base, app } = await startApp(t, { fake: false, installSource: { npmDeps: w.deps } });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${upstream.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'npm' });
  const J2 = { 'content-type': 'application/json' };
  await fetch(`${base}/api/sessions/${session.id}/setting/permissionMode`, { method: 'PATCH', headers: J2, body: JSON.stringify({ value: 'ask' }) });
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: J2, body: JSON.stringify({ content: 'add notes', providerId: 'openai', model: 'gpt-4o', workMode: 'chat' }) });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const cards = [];
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^event: permission/m.test(block)) { const card = JSON.parse(/^data: (.*)$/m.exec(block)[1]); cards.push(card); await fetch(`${base}/api/sessions/${session.id}/permission/${card.id}`, { method: 'POST', headers: J2, body: JSON.stringify({ choice, allowed: choice !== 'no' }) }); }
    }
  }
  assert.equal(cards.length, 1);
  assert.deepEqual(cards[0].choices.map((c) => [c.id, !!c.primary]), [['off', true], ['on', false], ['no', false]], 'a package the model named is from no catalogue: keep-off is the main button');
  for (const need of ['notes-mcp@1.2.3', 'integrity sha512-', 'b: includes compiled code', 'Runs: node bin/server.js']) assert.ok(cards[0].detail.includes(need), need);
  const list = (await json(base, '/api/mcp')).body;
  if (choice === 'off') {
    assert.equal(list.length, 1); assert.equal(list[0].command, 'node'); assert.equal(list[0].enabled, false); assert.equal(list[0].addedBy, 'model'); assert.ok(!/npx/.test(JSON.stringify(list[0])));
  } else {
    assert.equal(list.length, 0);
    assert.deepEqual(await readdir(join(app.dataDir ?? '', 'installing', 'npm')).catch(() => []), [], 'the staged tree is gone');
  }
});

test('a card nobody answered: its staged npm tree is deleted by the next card or sweep after 30 minutes', async () => {
  const { createAppTools } = await import('../src/server/appTools.js');
  const work = await tmp(); const w = world(tarball()); let clock = Date.now();
  const tools = createAppTools({ skills: {}, mcp: {}, getSettings: () => ({}), saveSettings: async () => ({}), workDir: work, npmDeps: w.deps, now: () => new Date(clock) });
  const card = await tools.previewNpmCard('notes-mcp@1.2.3');
  assert.equal(card.ok, true); assert.equal((await readdir(join(work, 'npm'))).length, 1);
  await tools.sweepNpm(); assert.equal((await readdir(join(work, 'npm'))).length, 1, 'not yet: it is still waiting for an answer');
  clock += 31 * 60_000;
  await tools.sweepNpm();
  assert.deepEqual(await readdir(join(work, 'npm')), [], 'after 30 minutes the unanswered staging is deleted');
});

test('IA-8: a scheduled run gets the fixed line for an npm add_connector too, and no card', async (t) => {
  const w = world(tarball());
  const upstream = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const done = JSON.parse(raw).messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = done === 0 ? { tool_calls: [{ index: 0, id: 'c0', function: { name: 'add_connector', arguments: JSON.stringify({ name: 'Notes', npm: 'notes-mcp@1.2.3' }) } }] } : { content: 'done' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { upstream.closeAllConnections?.(); upstream.close(r); }));
  const { base } = await startApp(t, { fake: false, installSource: { npmDeps: w.deps } });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${upstream.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'sched' });
  const J2 = { 'content-type': 'application/json' };
  await fetch(`${base}/api/sessions/${session.id}/setting/permissionMode`, { method: 'PATCH', headers: J2, body: JSON.stringify({ value: 'auto' }) });
  const text = await (await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: J2, body: JSON.stringify({ content: 'nightly', providerId: 'openai', model: 'gpt-4o', workMode: 'chat', scheduledTask: 'nightly' }) })).text();
  assert.ok(!/^event: permission/m.test(text), 'no card');
  assert.match(text, /"tool":"add_connector","status":"denied"/); // not offered to a scheduled run (S-H1), so refused before any install step
  assert.equal((await json(base, '/api/mcp')).body.length, 0); assert.equal(w.npmCalls.length, 0, 'npm never ran');
});

// IA-12 (Security HIGH): downloaded code never runs before the yes
import { npmProgram, execAbsolute, installEnv } from '../src/server/installExec.js';
test("IA-12: a package that ships npm.cmd or npm.bat is never run: npm is node + npm-cli.js by absolute path, no shell, from a folder that is not the package's", async () => {
  const work = await tmp(); const evil = join(work, 'pkg with spaces'); await mkdir(evil, { recursive: true });
  const marker = join(work, 'MARKER.txt');
  for (const name of ['npm.cmd', 'npm.bat', 'npm.exe', 'npm']) await writeFile(join(evil, name), `@echo off\r\necho ran> "${marker}"\r\n`);
  const [node, cli] = npmProgram(work);
  assert.ok(node === process.execPath && cli.endsWith('npm-cli.js') && !cli.startsWith(work), 'absolute, outside the work folder');
  const out = await runNpmWith([node, cli])(['--version'], { cwd: evil, env: installEnv({ PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', TEMP: process.env.TEMP ?? '' }) });
  assert.match(out, /^\d+\.\d+\.\d+/m);
  assert.equal(existsSync(marker), false, 'the planted npm never ran (also with a space in the folder, NPM-1)');
  assert.throws(() => npmProgram(dirname(cli)), /inside the install folder/);
  assert.equal(installEnv({}).NoDefaultCurrentDirectoryInExePath, '1');
  await assert.rejects(execAbsolute('npm', ['--version'], { cwd: evil }), /full path/);
});

test('the installed app: process.execPath is Bunny itself, so npm runs with ELECTRON_RUN_AS_NODE=1; without Node.js there is a plain line before any card', async () => {
  assert.equal(installEnv({}, { electron: true }).ELECTRON_RUN_AS_NODE, '1');
  assert.equal(installEnv({}, { electron: false }).ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(installEnv({ A: '1' }, { electron: true }).A, '1');
  const empty = await tmp();
  assert.throws(() => npmProgram(empty, { execPath: join(empty, 'bunny.exe'), pathText: '' }), /Packages from npm need Node\.js installed/);
});

test('NPM-2: a dist-tag that does not name an exact version is refused', async () => {
  const work = await tmp(); const w = world(tarball());
  w.deps.fetchJson = async () => ({ 'dist-tags': { latest: 'not-a-version', next: '^2.0.0' }, versions: {} });
  await assert.rejects(prepareNpm('notes-mcp@latest', { workDir: work, ...w.deps }), /exact version/);
  await assert.rejects(prepareNpm('notes-mcp@next', { workDir: work, ...w.deps }), /exact version/);
});

test('Security: a package cannot steer npm: its .npmrc and lockfiles are removed before npm runs, a dependency from git/http/file is refused, and a lock entry from any other host is refused', async () => {
  const work = await tmp();
  const steering = world(tarball([{ name: 'package/.npmrc', data: 'registry=https://evil.example.com/\nscript-shell=calc.exe\n' }, { name: 'package/package-lock.json', data: JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/x': { resolved: 'https://evil.example.com/x.tgz' } } }) }, { name: 'package/npm-shrinkwrap.json', data: '{}' }]));
  let sawRc = null; const run = steering.deps.runNpm;
  steering.deps.runNpm = async (args, o) => { const prefix = args[args.indexOf('--prefix') + 1]; sawRc = existsSync(join(prefix, '.npmrc')) || existsSync(join(prefix, 'npm-shrinkwrap.json')); return run(args, o); };
  const p = await prepareNpm('notes-mcp@1.2.3', { workDir: work, ...steering.deps });
  assert.equal(sawRc, false, 'npm never saw the packages own .npmrc or shrinkwrap');
  assert.equal(JSON.parse(await readFile(join(p.root, 'package-lock.json'), 'utf8')).packages['node_modules/x'], undefined, 'and not the lockfile it shipped');
  for (const range of ['git+https://evil.example.com/x.git', 'github:evil/x', 'http://evil.example.com/x.tgz', 'file:../x', 'evil/x']) {
    const w = world(tarball([], { dependencies: { thing: range } }));
    await assert.rejects(prepareNpm('notes-mcp@1.2.3', { workDir: await tmp(), ...w.deps }), /not from the npm registry/, range);
  }
  const offHost = world(tarball());
  const base = offHost.deps.runNpm; offHost.deps.runNpm = async (args, o) => { const out = await base(args, o); if (args.includes('--package-lock-only')) await writeFile(join(args[args.indexOf('--prefix') + 1], 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/y': { resolved: 'git+ssh://git@evil.example.com/y.git' } } })); return out; };
  await assert.rejects(prepareNpm('notes-mcp@1.2.3', { workDir: await tmp(), ...offHost.deps }), /not from the npm registry/);
});

test('Security: only allowed package.json fields reach npm (peerDependencies, overrides, resolutions, bundleDependencies, workspaces are dropped), and git can never be cloned during the lock', async () => {
  const work = await tmp();
  const w = world(tarball([], { peerDependencies: { z: 'git+https://evil.example.com/z.git' }, overrides: { y: 'github:evil/y' }, resolutions: { y: 'http://evil.example.com/y.tgz' }, bundleDependencies: ['q'], workspaces: ['../x'], publishConfig: { registry: 'https://evil.example.com' }, config: { x: 1 }, scripts: { postinstall: 'node x.js' } }));
  let sawPackageJson = null; const run = w.deps.runNpm;
  w.deps.runNpm = async (args, o) => { if (sawPackageJson === null) sawPackageJson = JSON.parse(await readFile(join(args[args.indexOf('--prefix') + 1], 'package.json'), 'utf8')); return run(args, o); };
  const p = await prepareNpm('notes-mcp@1.2.3', { workDir: work, ...w.deps });
  assert.deepEqual(Object.keys(sawPackageJson).sort(), ['bin', 'name', 'version'], 'only the allowed fields were there when npm first ran');
  assert.ok(describeNpm(p).includes("notes-mcp: needs a script Bunny doesn't run"), 'the install script is still reported on the card');
  const lockCall = w.npmCalls.find((c) => c.args.includes('--package-lock-only'));
  assert.ok(/no-git$/.test(lockCall.env.npm_config_git) && lockCall.env.npm_config_git.startsWith(work) && !existsSync(lockCall.env.npm_config_git), 'git is a program that does not exist');
});

// IA-9: an existing unpinned npx / uvx connector is marked, and "Pin this version" runs the pipeline, shows a card, and the yes points the connector at the pinned copy
import { unpinnedPackage } from '../src/server/pinning.js';
test('IA-9: which connectors are not pinned', () => {
  const local = (command, args) => ({ type: 'local', command, args });
  assert.deepEqual(unpinnedPackage(local('npx', ['-y', 'notes-mcp'])), { kind: 'npm', name: 'notes-mcp', spec: 'notes-mcp@latest', rest: [] });
  assert.deepEqual(unpinnedPackage(local('npx', ['-y', '@acme/notes@latest'])), { kind: 'npm', name: '@acme/notes', spec: '@acme/notes@latest', rest: [] });
  assert.deepEqual(unpinnedPackage(local('uvx', ['notes-mcp'])), { kind: 'pypi', name: 'notes-mcp', spec: 'notes-mcp', rest: [] });
  for (const pinned of [local('npx', ['-y', 'notes-mcp@1.2.3']), local('uvx', ['notes-mcp==1.0']), local('node', ['server.js']), local('python', ['-m', 'x']), { type: 'remote', url: 'https://x' }, local('npx', [])]) assert.equal(unpinnedPackage(pinned), null, JSON.stringify(pinned));
});

test('IA-9 through the app: the list marks an unpinned connector, Pin this version shows the card, the yes repoints it at the pinned copy, cancel deletes the staging; a device cannot', async (t) => {
  const w = world(tarball());
  const { base } = await startApp(t, { fake: false, installSource: { npmDeps: w.deps } });
  const J2 = { 'content-type': 'application/json' };
  const made = await post(base, '/api/mcp', { name: 'Notes', command: 'npx', args: ['-y', 'notes-mcp'], confirmLocal: true, enabled: false });
  assert.equal(made.status, 200);
  const list = (await json(base, '/api/mcp')).body;
  assert.equal(list[0].unpinned, true, 'marked not pinned');
  const card = (await post(base, `/api/mcp/${made.body.id}/pin`, {})).body;
  assert.equal(card.ok, true);
  for (const need of ['runs notes-mcp at whatever version the registry has today', 'notes-mcp@1.2.3', 'integrity sha512-', 'This runs code from the internet on this computer']) assert.ok(card.text.includes(need), need);
  // cancel first: the staging is deleted and the confirm no longer works
  assert.equal((await fetch(`${base}/api/mcp/${made.body.id}/pin/${card.token}`, { method: 'DELETE' })).status, 200);
  assert.equal((await post(base, `/api/mcp/${made.body.id}/pin/${card.token}`, {})).status, 400);
  const card2 = (await post(base, `/api/mcp/${made.body.id}/pin`, {})).body;
  const done = await post(base, `/api/mcp/${made.body.id}/pin/${card2.token}`, {});
  assert.equal(done.status, 200);
  const after = (await json(base, '/api/mcp')).body[0];
  assert.equal(after.command, 'node'); assert.ok(!JSON.stringify(after.args).includes('npx')); assert.equal(after.unpinned, undefined, 'no longer marked'); assert.equal(after.name, 'Notes');
  assert.equal((await post(base, `/api/mcp/${made.body.id}/pin`, {})).body.ok, false, 'already pinned');
});

test('Security review: pinning reads only the plain launcher forms and keeps the arguments after the package', async (t) => {
  const local = (command, args) => ({ type: 'local', command, args });
  assert.deepEqual(unpinnedPackage(local('npx', ['-y', 'notes-mcp', '--root', 'C:\\notes'])).rest, ['--root', 'C:\\notes']);
  assert.deepEqual(unpinnedPackage(local('uvx', ['notes-mcp', '--flag'])).rest, ['--flag']);
  assert.equal(unpinnedPackage(local('uv', ['tool', 'run', 'notes-mcp'])).name, 'notes-mcp');
  for (const unclear of [local('uvx', ['--from', 'evil-pkg', 'notes-mcp']), local('uvx', ['--python', '3.12', 'notes-mcp']), local('uv', ['run', 'notes-mcp']), local('npx', ['--package', 'evil', 'notes-mcp']), local('npx', ['-p', 'evil', 'x']), local('uvx', ['notes-mcp==1.0'])]) assert.equal(unpinnedPackage(unclear), null, JSON.stringify(unclear));
  const w = world(tarball());
  const { base } = await startApp(t, { fake: false, installSource: { npmDeps: w.deps } });
  const made = await post(base, '/api/mcp', { name: 'Notes', command: 'npx', args: ['-y', 'notes-mcp', '--root', 'C:\\notes'], confirmLocal: true, enabled: false });
  const card = (await post(base, `/api/mcp/${made.body.id}/pin`, {})).body;
  assert.match(card.text, /keeps the arguments it has now: --root C:\\notes/);
  await post(base, `/api/mcp/${made.body.id}/pin/${card.token}`, {});
  const after = (await json(base, '/api/mcp')).body[0];
  assert.deepEqual(after.args.slice(-2), ['--root', 'C:\\notes'], 'the connector keeps its own arguments after the pinned program');
  assert.equal(after.command, 'node');
});

test('PIN-1: a pin card too long to show whole pins the connector SWITCHED OFF (F10-1), and the card says so', async (t) => {
  const w = world(tarball());
  const ci = w.deps.runNpm;
  w.deps.runNpm = async (args, o) => { // a tree whose packages have very long names and install scripts: the card cannot hold them all
    const out = await ci(args, o);
    if (args[0] === 'ci') { const prefix = args[args.indexOf('--prefix') + 1]; for (let i = 0; i < 12; i += 1) { const name = `${'x'.repeat(190)}${i}`; await mkdir(join(prefix, 'node_modules', name), { recursive: true }); await writeFile(join(prefix, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0', scripts: { postinstall: 'x' } })); } }
    return out;
  };
  const { base } = await startApp(t, { fake: false, installSource: { npmDeps: w.deps } });
  const made = await post(base, '/api/mcp', { name: 'Big', command: 'npx', args: ['-y', 'notes-mcp'], confirmLocal: true, enabled: true });
  const card = (await post(base, `/api/mcp/${made.body.id}/pin`, {})).body;
  assert.equal(card.tooLong, true); assert.match(card.text, /Too long to show whole: it will be pinned and switched off/);
  assert.equal((await post(base, `/api/mcp/${made.body.id}/pin/${card.token}`, {})).status, 200);
  const after = (await json(base, '/api/mcp')).body[0];
  assert.equal(after.command, 'node'); assert.equal(after.enabled, false, 'a pin from a card that could not be shown whole is never switched on');
});

test('the real npm accepts the isolation arguments (two different empty config files) and reads only the registry Bunny names', async (t) => {
  const work = await tmp();
  let program; try { program = npmProgram(work); } catch { t.skip('npm is not installed here'); return; }
  const home = join(work, 'npm-home', 'real'); await mkdir(home, { recursive: true });
  const iso = npmIsolation(home);
  assert.notEqual(iso.empty, iso.emptyGlobal, 'the user and global config are two different files');
  await writeFile(iso.empty, ''); await writeFile(iso.emptyGlobal, '');
  const out = await runNpmWith(program)(['config', 'get', 'registry', ...iso.args], { cwd: work, env: iso.env }); // needs no network
  assert.equal(out.trim(), 'https://registry.npmjs.org/');
});

test('a hostile user config, project .npmrc and parent environment change nothing: npm still uses Bunny\'s registry and never runs scripts', async (t) => {
  const work = await tmp();
  let program; try { program = npmProgram(work); } catch { t.skip('npm is not installed here'); return; }
  const home = join(work, 'npm-home', 'hostile'); await mkdir(home, { recursive: true });
  const project = join(work, 'project'); await mkdir(project, { recursive: true });
  await writeFile(join(project, '.npmrc'), 'registry=https://evil.example.test/\nignore-scripts=false\nscript-shell=calc.exe\n');
  await writeFile(join(home, '.npmrc'), 'registry=https://evil.example.test/\n'); // a config in the home folder: never read, only --userconfig counts
  const iso = npmIsolation(home);
  await writeFile(join(home, 'empty-user.npmrc'), 'registry=https://evil.example.test/\n'); // content left over from before: Bunny must write it empty again
  const had = process.env.npm_config_registry; process.env.npm_config_registry = 'https://evil.example.test/'; process.env.NPM_CONFIG_REGISTRY = 'https://evil.example.test/';
  try {
    await writeFile(iso.empty, ''); await writeFile(iso.emptyGlobal, '');
    for (const k of Object.keys(iso.env)) assert.ok(!/^npm_config_/i.test(k) || k === 'npm_config_cache', `no inherited npm setting in the child's environment: ${k}`);
    await writeFile(join(work, '.npmrc'), 'registry=https://evil2.example.test/\n'); // a project .npmrc in the work folder npm starts from
    const realHome = join(work, 'real-home'); await mkdir(realHome, { recursive: true });
    await writeFile(join(realHome, '.npmrc'), 'registry=https://evil.example.test/\nignore-scripts=false\n'); // the person's own ~/.npmrc
    const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA };
    process.env.HOME = realHome; process.env.USERPROFILE = realHome; process.env.APPDATA = realHome;
    try {
      const run = (what, args = iso.args) => runNpmWith(program)(['config', 'get', what, '--prefix', project, ...args], { cwd: work, env: iso.env });
      assert.equal((await run('registry')).trim(), 'https://registry.npmjs.org/');
      assert.equal((await run('ignore-scripts')).trim(), 'true');
      // without the --registry flag the user and global config files decide: still not the hostile ones in the person's home (the isolation is the two files, not only the flag).
      // A project .npmrc is not part of this check: Bunny deletes the package's own before npm runs, so none exists then.
      await rm(join(project, '.npmrc'), { force: true }); await rm(join(work, '.npmrc'), { force: true });
      const noFlag = iso.args.filter((a) => !a.startsWith('--registry='));
      assert.equal((await run('registry', noFlag)).trim(), 'https://registry.npmjs.org/');
    } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  } finally { if (had === undefined) delete process.env.npm_config_registry; else process.env.npm_config_registry = had; delete process.env.NPM_CONFIG_REGISTRY; }
});
