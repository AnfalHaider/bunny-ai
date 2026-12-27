/**
 * F3: Commit in the Changes tab. Bunny's window may commit the files of its own Changes list, in the chat's folder (or its own copy, on the copy's branch). It never pushes,
 * amends, switches branch or runs for the model. git runs only through the helper given in (no shell, no hooks, no fsmonitor, no signing, safe environment).
 *
 * Order of the checks (Security's conditions): the `.git` entry is looked at without running git; the project's own filter programs are looked for before any other git call;
 * the paths come from a list the server computes again at that moment.
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const MESSAGE_MAX_BYTES = 8 * 1024;
const MAX_FILES = 500;
const FILTER_REFUSAL = 'This project runs its own programs on files, so commit from your own tool.';
const stop = (status, code, message) => Object.assign(new Error(message), { status, code });
const slash = (p) => p.split(sep).join('/');
const sameFolder = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const NUL = String.fromCharCode(0);

/**
 * @param {{ git: (args: string[], o?: object) => Promise<string>, filterDrivers: (folder: string) => Promise<string|null>, isSecretPath: (p: string) => boolean }} deps
 */
export function createGitCommit({ git, filterDrivers, isSecretPath }) {
  const run = (top, args, o = {}) => git(['--literal-pathspecs', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'protocol.allow=never', ...args], { cwd: top, ...o });

  /** An object store that borrows from other folders is refused (it could point at a network share): any non-blank line in the alternates file refuses; only a missing file is fine. */
  async function refuseAlternates(gitDir) {
    let text = '';
    try { text = await readFile(join(gitDir, 'objects', 'info', 'alternates'), 'utf8'); } catch (err) { if (err?.code !== 'ENOENT') throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.'); }
    if (text.length) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.');
  }

  /** The repository this folder is in, found without running git. */
  async function findTop(folder, copyRepo) {
    let dir = await realpath(folder);
    for (let i = 0; i < 40; i += 1) {
      let entry = null;
      try { entry = await lstat(join(dir, '.git')); } catch { /* not here */ }
      if (entry) {
        if (entry.isSymbolicLink()) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.');
        if (entry.isFile()) {
          // a worktree or submodule marker: only a copy Bunny made may point elsewhere, and only into its project's own .git
          const line = (await readFile(join(dir, '.git'), 'utf8').catch(() => '')).split(/\r?\n/).find((l) => l.startsWith('gitdir:')) ?? '';
          const target = line.slice(7).trim();
          if (!target || target.startsWith('\\\\') || target.startsWith('//') || !copyRepo) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.');
          const abs = resolve(dir, target); // folds any '..' before the parent is looked at
          if (!sameFolder(resolve(dirname(abs)), resolve(copyRepo, '.git', 'worktrees'))) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.'); // a copy's own entry, directly under the project's .git/worktrees
          // the entry must belong to THIS copy: its gitdir points back here, its commondir is the project's own .git
          const norm = (x) => (process.platform === 'win32' ? resolve(x).toLowerCase() : resolve(x));
          const back = (await readFile(join(abs, 'gitdir'), 'utf8').catch(() => '')).trim();
          const common = (await readFile(join(abs, 'commondir'), 'utf8').catch(() => '')).trim();
          if (!back || !common || norm(resolve(abs, back)) !== norm(join(dir, '.git')) || common !== '../..' || norm(resolve(abs, common)) !== norm(join(copyRepo, '.git'))) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.');
          await refuseAlternates(join(copyRepo, '.git'));
        }
        else {
          // a plain repository folder never has a commondir (that marks a linked worktree), and its object store never borrows from a network folder
          if (existsSync(join(dir, '.git', 'commondir'))) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.');
          await refuseAlternates(join(dir, '.git'));
        }
        return dir;
      }
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
    throw stop(400, 'git.notRepo', 'This folder is not in a git repository.');
  }

  /** Does a folder between the repository's top and this file hold its own .git (a submodule or a nested repository)? */
  async function insideNestedRepo(top, rel) {
    const parts = rel.split('/');
    let dir = top;
    for (const part of parts.slice(0, -1)) {
      dir = join(dir, part);
      try { await lstat(join(dir, '.git')); return true; } catch { /* none here */ }
    }
    return false;
  }

  const parseStatus = (raw) => {
    const text = raw.length > 2 && raw[1] === ' ' && raw[2] !== ' ' ? ` ${raw}` : raw; // the git helper trims its output: a first entry like " M a.txt" lost its leading space
    const parts = text.split(NUL);
    const out = new Map();
    for (let i = 0; i < parts.length; i += 1) {
      const e = parts[i];
      if (e.length < 4) continue;
      const x = e[0]; const y = e[1]; const path = e.slice(3);
      out.set(path, { x, y });
      if (x === 'R' || x === 'C') i += 1; // the old name follows
    }
    return out;
  };

  /** What the dialog shows and what the commit is checked against. */
  async function inspect({ folder, listed, copyRepo = null }) {
    const top = await findTop(folder, copyRepo);
    if ((await filterDrivers(top)) !== null) throw stop(400, 'git.filters', FILTER_REFUSAL); // before any other git call
    const settings = (key) => run(top, ['config', '--get', key]).catch((err) => { if (err?.exit === 1) return ''; throw err; });
    if (await settings('core.worktree')) throw stop(400, 'git.refused', 'This folder is not a git repository Bunny can commit in.');
    const gitDir = await run(top, ['rev-parse', '--absolute-git-dir']);
    for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
      if (existsSync(join(gitDir, marker))) throw stop(409, 'git.inProgress', 'A merge, rebase or cherry-pick is in progress. Finish it in your own tool first.');
    }
    if (existsSync(join(gitDir, 'index.lock'))) throw stop(409, 'git.locked', 'Git is busy with this project (index.lock). Try again in a moment.');
    const branch = await run(top, ['symbolic-ref', '-q', '--short', 'HEAD']).catch(() => '');
    if (!branch) throw stop(409, 'git.detached', 'This project is on no branch (detached HEAD). Switch to a branch in your own tool first.');
    const commit = await run(top, ['rev-parse', '-q', '--verify', 'HEAD']).catch(() => '');
    const status = parseStatus(await run(top, ['status', '--porcelain=v1', '-z', '--ignore-submodules=all', '--untracked-files=all']));
    const real = await realpath(folder);
    const wanted = [];
    for (const p of listed ?? []) {
      const rel = slash(relative(top, resolve(real, p)));
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
      if (await insideNestedRepo(top, rel)) continue; // a submodule or another repository: not this commit's
      if (!wanted.includes(rel)) wanted.push(rel);
    }
    const inStatus = wanted.filter((p) => status.has(p));
    const notChanged = wanted.filter((p) => !status.has(p));
    let ignored = new Set();
    if (notChanged.length) {
      const out = await git(['-c', 'gc.auto=0', '-c', 'core.quotePath=false', 'check-ignore', '--', ...notChanged], { cwd: top }).catch((err) => { if (err?.exit === 1 || err?.exit === 128) return ''; throw err; });
      ignored = new Set(out.split(/\r?\n/).filter((l) => notChanged.includes(l)));
    }
    const files = [
      ...inStatus.map((path) => { const s = status.get(path); const staged = s.x !== ' ' && s.x !== '?' && s.x !== '!'; return { path, state: s.x === '?' ? 'new' : (s.x === 'D' || s.y === 'D') ? 'deleted' : 'changed', staged, secret: Boolean(isSecretPath(path)), ignored: false }; }),
      ...[...ignored].map((path) => ({ path, state: 'ignored', staged: false, secret: Boolean(isSecretPath(path)), ignored: true })),
    ];
    const others = [...status.keys()].filter((p) => !inStatus.includes(p)).length;
    const name = (await settings('user.name').catch(() => '')).trim();
    const email = (await settings('user.email').catch(() => '')).trim();
    const signing = /^(true|1|yes|on)$/i.test(await run(top, ['config', '--file', join(gitDir, 'config'), '--get', 'commit.gpgsign']).catch(() => ''));
    return { top, repository: top, branch, head: `${branch}@${commit}`, files, others, needsIdentity: !name || !email, signing };
  }

  /** @returns {Promise<{ count: number, branch: string, short: string }>} */
  async function commit({ folder, listed, copyRepo = null, message, files, head, name = '', email = '' }) {
    const msg = typeof message === 'string' ? message : '';
    if (!msg.trim()) throw stop(400, 'git.noMessage', 'Write a message for the commit.');
    if (msg.includes(NUL) || Buffer.byteLength(msg, 'utf8') > MESSAGE_MAX_BYTES) throw stop(400, 'git.badMessage', 'The message is too long or holds a character git cannot take.');
    if (!Array.isArray(files) || !files.length) throw stop(400, 'git.noFiles', 'Tick at least one file.');
    if (files.length > MAX_FILES || files.some((f) => typeof f !== 'string')) throw stop(400, 'git.badFiles', 'That list of files is not one Bunny can commit.');
    const identity = [];
    if (name || email) {
      const ok = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f<>]/.test(v);
      if (!ok(name, 100) || !ok(email, 200)) throw stop(400, 'git.badIdentity', 'The name and email cannot hold line breaks, "<" or ">".');
      identity.push('-c', `user.name=${name}`, '-c', `user.email=${email}`);
    }
    const now = await inspect({ folder, listed, copyRepo });
    if (typeof head !== 'string' || head !== now.head) throw stop(409, 'git.changed', 'Something changed. Look again.');
    if (now.needsIdentity && !identity.length) throw stop(400, 'git.noIdentity', 'Git has no name and email set for this project. Fill in both boxes.');
    const allowed = new Map(now.files.filter((f) => !f.ignored).map((f) => [f.path, f]));
    const unique = [...new Set(files)];
    for (const f of unique) if (!allowed.has(f)) throw stop(409, 'git.changed', 'Something changed. Look again.');
    try { await run(now.top, ['add', '-A', '--', ...unique]); } catch (err) { throw stop(500, 'git.failed', `Nothing was committed. ${firstLine(err)}`); }
    try {
      await run(now.top, [...identity, 'commit', '--only', '--no-verify', '--no-gpg-sign', '-m', msg, '--', ...unique]);
    } catch (err) { throw stop(500, 'git.commitFailed', `The files are staged but not committed. ${firstLine(err)}`); }
    const short = await run(now.top, ['rev-parse', '--short', 'HEAD']).catch(() => '');
    return { count: unique.length, branch: now.branch, short };
  }

  /** Is this folder in a git repository Bunny could commit in? Looked at without running git (the Changes tab shows the button from this). */
  const isRepo = (folder, copyRepo = null) => findTop(folder, copyRepo).then(() => true, () => false);

  return { inspect, commit, isRepo };
}

const firstLine = (err) => String(err?.message ?? '').split(/\r?\n/)[0].slice(0, 200);
