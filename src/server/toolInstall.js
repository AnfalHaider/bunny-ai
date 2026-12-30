/**
 * W6-6: install a tool (an MCP server written in Node.js) from a public GitHub repository, with the person's yes on a card.
 *
 * What makes this safe enough to offer:
 *  - the card is made from what GitHub says about ONE commit (its sha, the files it holds, the exact install command), and the install
 *    happens at that commit or not at all: if the branch moved between the card and the clone, nothing is installed;
 *  - the code goes only into <data folder>\tools\<owner>-<repo>-<sha7>, never into the chat's folder, and nothing outside it is touched;
 *  - npm runs with --ignore-scripts (flag and environment): no preinstall, install or postinstall script of the repository or of its
 *    dependencies runs while installing; the server's own code runs only when the person switches the connector on and it starts;
 *  - npm and git read none of the person's own settings files, and every address a lock file or package.json names must be the public npm registry;
 *  - removing the connector removes the folder, after checking the saved name still points inside the tools folder.
 * Only public repositories, only Node.js servers. A Python or other server is added by the person in Settings, Customize.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, rm, rmdir, stat, unlink } from 'node:fs/promises';
import { basename, delimiter, dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';

export const TOOLS_DIR = 'tools';
const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const STEP_TIMEOUT_MS = 5 * 60_000;
const REGISTRY = 'https://registry.npmjs.org/';
// A repository's own npm settings can run its code even with --ignore-scripts (git=, script-shell=, a .pnpmfile): they are deleted before npm runs.
const SETTINGS_FILES = ['.npmrc', '.yarnrc', '.yarnrc.yml', '.pnpmfile.cjs'];
// npm reads addresses from a yarn.lock too, and from a committed node_modules: both go before it runs.
const NOT_FOR_NPM = ['yarn.lock', 'node_modules'];
const LOCK_FILES = ['package-lock.json', 'npm-shrinkwrap.json'];
const LOCK_MAX = 5 << 20; // a lock file is read up to here; a longer one is refused
const DEPENDENCY_MAPS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides'];
// a version, a range, a tag or an npm: alias; never an address, a folder or a file
const PLAIN_SPEC = /^(?:npm:(?:@[\w.-]+\/)?[\w.-]+(?:@[\w.^~<>=*|+\s-]*)?|\$(?:@[\w.-]+\/)?[\w.-]+|(?!\.+$)(?![^]*\.(?:tgz|tar\.gz|tar)$)[\w.^~<>=*|+\s-]+)$/;
const NOT_PUBLIC = 'points at addresses other than the public npm registry, so Bunny will not install it';

/** What may be shown of an address: its host, or else its kind. Never a path. */
function hostOf(value) {
  const text = String(value);
  try { const { host } = new URL(text); if (host) return host; } catch { /* not an address */ }
  return /^[a-z+.-]{2,20}:/i.exec(text)?.[0] ?? 'a folder or repository';
}

/** The first dependency in these maps (overrides nest) that is not a plain version, or null. */
function badSpec(holder) {
  const walk = (value) => {
    if (typeof value === 'string') return PLAIN_SPEC.test(value) ? null : value;
    for (const inner of Object.values(value ?? {})) { const bad = walk(inner); if (bad !== null) return bad; }
    return null;
  };
  for (const key of DEPENDENCY_MAPS) { const bad = walk(holder?.[key]); if (bad !== null) return bad; }
  return null;
}

const fromRegistry = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && u.host === 'registry.npmjs.org' && !u.username && !u.password; } catch { return false; } };

/** The first thing in a lock file that npm would fetch from anywhere but the public registry, as it may be shown; or null. */
function badInLock(lock) {
  const check = (entry, name) => {
    if (entry?.link) return 'link:';
    if (entry?.resolved !== undefined && !fromRegistry(entry.resolved)) return hostOf(entry.resolved);
    if (name && entry?.version !== undefined && !PLAIN_SPEC.test(String(entry.version))) return hostOf(entry.version);
    return null;
  };
  for (const [name, entry] of Object.entries(lock.packages ?? {})) {
    const spec = badSpec(entry);
    const bad = check(entry, name) ?? (spec === null ? null : hostOf(spec));
    if (bad) return bad;
  }
  const queue = [...Object.entries(lock.dependencies ?? {})]; // the older form nests
  for (let i = 0; i < queue.length; i += 1) {
    const [name, entry] = queue[i];
    const bad = check(entry, name);
    if (bad) return bad;
    queue.push(...Object.entries(entry?.dependencies ?? {}));
  }
  return null;
}

/** After an install, with a lock file or without: everything in node_modules came from the public registry, or the install is refused. */
async function checkInstalled(target) {
  const dir = join(target, 'node_modules');
  const unchecked = () => new Error('What npm installed for this tool could not be checked, so Bunny did not install it.');
  const names = await readdir(dir).catch((err) => { if (err.code === 'ENOENT') return []; throw unchecked(); });
  if (!names.length) return; // nothing was installed
  const file = join(dir, '.package-lock.json'); // npm's own record of what it put there
  let packages = null;
  try { if ((await stat(file)).size <= LOCK_MAX) packages = JSON.parse(await readFile(file, 'utf8')).packages; } catch { packages = null; }
  if (!packages || typeof packages !== 'object') throw unchecked();
  for (const entry of Object.values(packages)) {
    const bad = entry?.link ? 'link:' : entry?.resolved !== undefined && !fromRegistry(entry.resolved) ? hostOf(entry.resolved) : null;
    if (bad) throw new Error(`This tool's dependencies would be installed from addresses other than the public npm registry, so Bunny did not install it (first: ${bad}).`);
  }
}

/** Remove a folder and everything in it WITHOUT ever following a link: a link (a symbolic link or a junction) is removed as a link, never its target. */
export async function removeTree(path) {
  const info = await lstat(path).catch(() => null);
  if (!info) return;
  if (info.isSymbolicLink()) { await rm(path, { force: true, recursive: false }).catch(async () => { await unlink(path).catch(() => rmdir(path)); }); return; }
  if (!info.isDirectory()) { await unlink(path); return; }
  for (const name of await readdir(path)) await removeTree(join(path, name));
  await rmdir(path);
}

/** A file or folder still in use by a program: Windows says EBUSY or EPERM. */
const isInUse = (err) => ['EBUSY', 'EPERM', 'ENOTEMPTY', 'EACCES'].includes(err?.code);

/** "owner/repo" from a short name or a github.com link. */
export function cleanRepo(value) {
  const text = String(value ?? '').trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const m = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})(?:\/(?:tree|blob)\/.*)?$/.exec(text);
  if (!m || m[2] === '.' || m[2] === '..') throw new Error('Give the repository as owner/name or a github.com link.');
  return `${m[1]}/${m[2]}`;
}

/** The folder name of one installed tool: one path segment, from the repository and the first 7 characters of the commit. */
export function toolFolderName(full, sha) {
  return `${full.replace('/', '-')}-${String(sha).slice(0, 7)}`.replace(/[^\w.-]/g, '-');
}

/** The text of an answer, or null when it is longer than `max` bytes: reading stops there. */
async function textUpTo(res, max) {
  const parts = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > max) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** Settings files of Bunny's own in its tools folder: npm and git are pointed at them instead of the person's. On Windows git's names the system's certificate store. */
function emptySettings(home) {
  const dir = join(home, '.programs');
  mkdirSync(join(dir, 'npm-cache'), { recursive: true });
  const [user, global, git] = ['npm-user', 'npm-global', 'gitconfig'].map((name) => join(dir, name)); // npm refuses one file for both of its two
  for (const file of [user, global]) writeFileSync(file, '');
  writeFileSync(git, process.platform === 'win32' ? '[http]\n\tsslBackend = schannel\n' : '');
  return { npm_config_userconfig: user, npm_config_globalconfig: global, npm_config_cache: join(dir, 'npm-cache'), GIT_CONFIG_GLOBAL: git, GIT_CONFIG_NOSYSTEM: '1' };
}

/** Where the programs run: the environment is a short list, never the person's tokens, and npm is told twice not to run scripts. */
export function installEnv(home) {
  const keep = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'ProgramFiles', 'ProgramData', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'];
  const env = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  // NoDefaultCurrentDirectoryInExePath: Windows does not look in the current folder (the clone) for a program first
  return { ...env, ...emptySettings(home), NoDefaultCurrentDirectoryInExePath: '1', GIT_TERMINAL_PROMPT: '0', npm_config_ignore_scripts: 'true', npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' };
}

/**
 * Where a program really is: the first ABSOLUTE entry of PATH that holds it. A relative entry (".", "") is skipped, so the folder the
 * program runs in (the clone: it may hold an npm.cmd, an npm.bat or a git.exe of its own) is never searched. Found once, then kept.
 */
function findOnPath(names) {
  const raw = process.env.PATH ?? process.env.Path ?? '';
  for (const dir of raw.split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      try { if (statSync(candidate).isFile()) return candidate; } catch { /* not here */ }
    }
  }
  return null;
}

let located = null;
/** git, node and npm's own script, as absolute paths. */
export function locatePrograms() {
  if (located) return located;
  const windows = process.platform === 'win32';
  const git = findOnPath(windows ? ['git.exe'] : ['git']);
  let node = findOnPath(windows ? ['node.exe'] : ['node']);
  if (!node && /^node(\.exe)?$/i.test(basename(process.execPath))) node = process.execPath;
  // npm's script sits beside node (Windows) or one folder up under lib (Unix); else beside an npm shim found on PATH
  const shim = findOnPath(windows ? ['npm.cmd', 'npm'] : ['npm']);
  const options = [];
  if (node) options.push(join(dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(dirname(node), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  if (shim) options.push(join(dirname(shim), 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(dirname(shim), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  const npmCli = options.find((p) => { try { return statSync(p).isFile(); } catch { return false; } }) ?? null;
  located = { git, node, npmCli };
  return located;
}

/** Run one fixed program with fixed arguments: 'git' and 'npm' are looked up ONCE as absolute paths (see findOnPath), npm runs as `node npm-cli.js`, no shell anywhere. */
export function runCommand(file, args, { cwd, home = cwd }) {
  return new Promise((resolveRun, reject) => {
    const where = locatePrograms();
    let program = file;
    let argv = args;
    if (file === 'git') {
      if (!where.git) { reject(new Error('git was not found on this computer, so a tool cannot be installed from GitHub. Install Git for Windows and try again.')); return; }
      program = where.git;
    } else if (file === 'npm') {
      if (!where.node || !where.npmCli) { reject(new Error('Node.js and npm were not found on this computer, so a tool cannot be installed. Install Node.js and try again.')); return; }
      program = where.node;
      argv = [where.npmCli, ...args];
    }
    // npm is given no git: a dependency of a dependency could name a git address, which nothing checks beforehand. Bunny's own clone keeps its git.
    const env = file === 'npm' ? { ...installEnv(home), npm_config_git: join(home, '.programs', 'no-git-for-npm') } : installEnv(home);
    execFile(program, argv, { cwd, env, timeout: STEP_TIMEOUT_MS, windowsHide: true, maxBuffer: 8 << 20, shell: false }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).replace(/\s+/g, ' ').trim().slice(0, 400)));
      else resolveRun(String(stdout));
    });
  });
}

export function createToolInstaller({ dataDir, mcp, fetchImpl = globalThis.fetch, cloneUrl = (full) => `https://github.com/${full}.git`, runner = runCommand, removeTreeImpl = removeTree }) {
  const toolsRoot = () => resolve(dataDir, TOOLS_DIR);

  async function getJson(url, what) {
    const res = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Bunny-AI' }, redirect: 'error' });
    if (res.status === 404) throw new Error(`GitHub has no public ${what} there.`);
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for the ${what}.`);
    return res.json();
  }

  /** What GitHub says about the repository at one commit, and what installing it would do. Nothing is downloaded to disk. */
  async function inspect(repo) {
    const full = cleanRepo(repo);
    const meta = await getJson(`${API}/repos/${full}`, 'repository');
    if (meta.private) throw new Error('Only public repositories can be installed from here.');
    // everything on the card that the repository controls is checked first: one plain line each, no control characters, no way to look like a card line of ours
    const branch = String(meta.default_branch ?? 'main');
    if (!/^[\w@./-]{1,100}$/.test(branch)) throw new Error('The repository\'s default branch has an unusual name, so Bunny AI will not install from it.');
    const head = await getJson(`${API}/repos/${full}/commits/${encodeURIComponent(branch)}`, 'branch');
    const sha = String(head.sha ?? '');
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('GitHub did not give a commit for the repository.');
    const tree = await getJson(`${API}/repos/${full}/git/trees/${sha}?recursive=1`, 'file list');
    const files = new Set((tree.tree ?? []).filter((t) => t.type === 'blob').map((t) => t.path));
    if (!files.has('package.json')) {
      throw new Error('This repository has no package.json, so it is not a Node.js tool. Only Node.js servers can be installed from here; add another kind in Settings, Customize.');
    }
    const raw = await fetchImpl(`${RAW}/${full}/${sha}/package.json`, { headers: { 'user-agent': 'Bunny-AI' }, redirect: 'error' });
    let pkg = null;
    try { pkg = JSON.parse(await raw.text()); } catch { pkg = null; }
    if (!pkg || typeof pkg !== 'object') throw new Error('The package.json of this repository could not be read.');
    const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin && typeof pkg.bin === 'object' ? Object.values(pkg.bin).find((v) => typeof v === 'string') : null;
    const entry = String(bin ?? pkg.main ?? '').replace(/^\.[\\/]/, '').replace(/\\/g, '/');
    if (!entry || entry.startsWith('/') || entry.split('/').includes('..') || !/^[\w@./-]{1,200}$/.test(entry)) {
      throw new Error('The package.json does not name a program to start (no "bin" or "main"), so Bunny AI does not know how to run this tool.');
    }
    const locks = LOCK_FILES.filter((f) => files.has(f));
    const lock = locks.length > 0;
    for (const file of locks) {
      const res = await fetchImpl(`${RAW}/${full}/${sha}/${file}`, { headers: { 'user-agent': 'Bunny-AI' }, redirect: 'error' });
      if (!res.ok) throw new Error(`This tool's lock file could not be read (GitHub answered ${res.status}), so Bunny will not install it.`);
      const text = await textUpTo(res, LOCK_MAX);
      if (text === null) throw new Error('This tool\'s lock file is larger than Bunny reads, so Bunny will not install it.');
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { parsed = null; }
      const bad = parsed && typeof parsed === 'object' ? badInLock(parsed) : 'unreadable';
      if (bad) throw new Error(`This tool's lock file ${NOT_PUBLIC} (first: ${bad}).`);
    }
    const spec = pkg.workspaces ? 'workspace:' : badSpec(pkg);
    if (spec !== null) throw new Error(`This tool's package.json ${NOT_PUBLIC} (first: ${hostOf(spec)}).`);
    const install = lock ? ['ci', '--ignore-scripts', `--registry=${REGISTRY}`] : ['install', '--ignore-scripts', `--registry=${REGISTRY}`];
    const name = String(full.split('/')[1]).slice(0, 60);
    const folder = toolFolderName(full, sha);
    const where = join(toolsRoot(), folder);
    const lines = [
      'Install a tool from GitHub',
      `Repository: ${full}  (${Number(meta.stargazers_count ?? 0)} stars, last push ${/^\d{4}-\d\d-\d\d/.test(String(meta.pushed_at ?? '')) ? String(meta.pushed_at).slice(0, 10) : 'unknown'})`,
      `Version: commit ${sha.slice(0, 7)} on ${branch}${/^[\w.+-]{1,30}$/.test(String(pkg.version ?? '')) ? `, package version ${pkg.version}` : ''}`,
      `It goes in: ${where}`,
      `Install command: npm ${install.join(' ')}   (install scripts are NOT run)`,
      'The repository\'s own npm settings (.npmrc, .yarnrc, .pnpmfile.cjs) are deleted and ignored.',
      ...(lock ? [] : ['There is no package-lock.json, so npm install picks the newest versions of its dependencies.']),
      `It will start with: node ${entry}`,
      'It is added switched ON, so its program starts when Bunny AI next needs its tools.',
      'This runs code from the internet on this computer.',
    ];
    return { repo: full, sha, branch, name, folder, entry, install, lock, stars: Number(meta.stargazers_count ?? 0), pushedAt: String(meta.pushed_at ?? ''), cardText: lines.join('\n') };
  }

  /** Install at exactly the commit the person was shown. */
  async function install({ repo, expectSha, enabled = true }) {
    if (!/^[0-9a-f]{40}$/.test(String(expectSha ?? ''))) throw new Error('A tool is only installed after the person has seen its card.');
    const plan = await inspect(repo);
    if (plan.sha !== expectSha) throw new Error('The repository changed after the card was shown (a newer commit), so nothing was installed. Ask again to see the new card.');
    const root = toolsRoot();
    const target = join(root, plan.folder);
    if (relative(root, target).startsWith('..') || isAbsolute(relative(root, target))) throw new Error('The tool folder would be outside Bunny AI\'s tools folder, so nothing was installed.');
    if (await stat(target).then(() => true, () => false)) throw new Error(`${plan.repo} at commit ${plan.sha.slice(0, 7)} is already installed.`);
    await mkdir(root, { recursive: true });
    try {
      await runner('git', ['clone', '--depth', '1', '--no-tags', '--single-branch', cloneUrl(plan.repo), target], { cwd: root, home: root });
      const head = String(await runner('git', ['rev-parse', 'HEAD'], { cwd: target, home: root })).trim();
      if (head !== plan.sha) throw new Error('The repository changed after the card was shown (a newer commit), so nothing was installed. Ask again to see the new card.');
      for (const name of SETTINGS_FILES) await rm(join(target, name), { force: true, recursive: false }).catch(() => {}); // a file or a link, never a target
      for (const name of NOT_FOR_NPM) await removeTree(join(target, name)).catch(() => {}); // a link is removed as a link
      await runner('npm', plan.install, { cwd: target, home: root });
      await checkInstalled(target);
      const entryPath = resolve(target, plan.entry);
      const inside = relative(target, entryPath);
      if (inside.startsWith('..') || isAbsolute(inside) || !(await stat(entryPath).then((s) => s.isFile(), () => false))) throw new Error(`The program ${plan.entry} is not in the repository, so the tool cannot be started.`);
      const added = await mcp.add({ name: plan.name, command: 'node', args: [entryPath], enabled: enabled !== false, source: { repo: plan.repo, sha: plan.sha, folder: plan.folder } });
      return `Installed ${plan.repo} (commit ${plan.sha.slice(0, 7)}) as the connector ${added.name}. Its install scripts were not run. ${enabled !== false ? 'It is switched on; its tools are offered from the next message.' : 'It is switched OFF, as the person chose; they can switch it on in Settings, Customize.'} Removing the connector removes its files.`;
    } catch (err) {
      await removeTreeImpl(target).catch(() => {}); // a half install is not kept (and a link in it is never followed: one rule)
      throw err;
    }
  }

  /** The folder of an installed tool, only if its saved name is one plain name that lands inside the tools folder. */
  function folderOf(server) {
    const name = server?.source?.folder;
    if (typeof name !== 'string' || !name) return null;
    const root = toolsRoot();
    const target = resolve(root, name);
    const rel = relative(root, target);
    if (name !== rel || name.includes('/') || name.includes('\\') || name.startsWith('.') || rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.includes(sep)) {
      throw new Error('This tool\'s saved folder is not inside Bunny AI\'s tools folder, so nothing was removed. Check the connector list file.');
    }
    return target;
  }

  /** Remove an installed tool's files (before its connector goes). Returns true when there were files to remove. */
  async function removeFiles(server) {
    const target = folderOf(server); // throws for a tampered path, before anything is removed
    if (!target) return false;
    try {
      // a few tries: Windows keeps a folder while a program runs in it
      for (let attempt = 1; ; attempt += 1) {
        try { await removeTreeImpl(target); break; } catch (err) {
          if (!isInUse(err) || attempt >= 3) throw err;
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    } catch (err) {
      if (isInUse(err)) throw Object.assign(new Error('The tool\'s folder is in use; close what uses it and try again.'), { code: 'tool.inUse' });
      throw err;
    }
    return true;
  }

  return { inspect, install, removeFiles, folderOf, toolsRoot };
}
