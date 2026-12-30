/**
 * Updates from GitHub Releases.
 *
 * A few seconds after start, and every few hours, the app asks GitHub for the latest
 * release. When it is newer than this copy, the installer is downloaded in the
 * background and checked against the SHA-512 the release publishes (latest.yml).
 * Nothing is installed behind the person's back: the window offers "Restart to
 * update", and an update that is ready is also installed when the app quits.
 *
 * The check uses the public feed. A local one that answers like GitHub's API is used only
 * when the app is started with --bunny-update-feed=<http address on this computer>.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export const RELEASES_FEED = 'https://api.github.com/repos/AnfalHaider/bunny-ai/releases/latest';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
export const FEED_ARG = '--bunny-update-feed=';
const LOG_LINES = 200;

/** Appends a line with the time to a small file that keeps its last 200 lines. A write that fails is left at that: it never stops anything. */
export function updateLog(file) {
  let last = Promise.resolve();
  return (line) => {
    const at = new Date().toISOString();
    last = last.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      const old = await readFile(file, 'utf8').catch(() => '');
      const lines = [...old.split('\n').filter(Boolean), `${at} ${line}`].slice(-LOG_LINES);
      await writeFile(file, `${lines.join('\n')}\n`, 'utf8');
    }).catch(() => {});
    return last;
  };
}

/** An http address on this computer, by exactly these names, with no user or password. */
function isLocalFeed(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && !u.username && !u.password;
  } catch { return false; }
}

/** The local feed this start names, or null for the public one. Only the start line counts: the BUNNY_UPDATE_FEED variable is not used. */
export function startFeed(argv = [], env = {}, log = () => {}) {
  if (env.BUNNY_UPDATE_FEED) log('update feed variable ignored');
  const named = argv.find((a) => String(a).startsWith(FEED_ARG));
  if (named === undefined) return null;
  const value = String(named).slice(FEED_ARG.length);
  if (isLocalFeed(value)) return value;
  log('update feed argument refused, public feed used');
  return null;
}

/**
 * fetch that follows redirects itself, so that each address on the way is looked at. With a local feed, every address is on the feed's own
 * origin. Otherwise every address is https (GitHub sends a download on to another host, which is followed).
 */
function guardedFetch(feed, fetchImpl) {
  const local = isLocalFeed(feed) ? new URL(feed).origin : null;
  return async (url, init = {}) => {
    let at = new URL(url);
    for (let hop = 0; hop <= 10; hop += 1) {
      if (local && at.origin !== local) throw new Error('A download left the address of the local update feed, so it was not fetched.');
      if (!local && at.protocol !== 'https:') throw new Error('A download address is not https, so it was not fetched.');
      const res = await fetchImpl(at.href, { ...init, redirect: 'manual' });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!next) return res;
      at = new URL(next, at);
    }
    throw new Error('The download was sent on too many times.');
  };
}

/**
 * E11: is this answer GitHub saying "too many checks from your address"? Anonymous requests get 60 an hour. Returns the sentence for the person, or null.
 * The reset time (the X-RateLimit-Reset header, seconds since 1970) is shown as a local clock time when GitHub sent it.
 */
export function rateLimitText(res) {
  const h = (name) => (typeof res?.headers?.get === 'function' ? res.headers.get(name) : null);
  const limited = res?.status === 429 || (res?.status === 403 && (h('x-ratelimit-remaining') === '0' || h('retry-after') !== null));
  if (!limited) return null;
  const reset = Number(h('x-ratelimit-reset'));
  const at = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  return `GitHub is limiting update checks, try later${at ? ` (resets at ${at})` : ''}.`;
}

/**
 * -1, 0 or 1, comparing versions the way semver does (a leading v and a +build part are ignored).
 * S-UPD: 0.1.9-rc.1 is OLDER than 0.1.9 (a release with a suffix comes before the plain one); suffixes are compared
 * piece by piece, numbers as numbers, and a number comes before a word.
 */
export function compareVersions(a, b) {
  const split = (v) => {
    const [core, ...rest] = String(v).trim().replace(/^v/i, '').split('+')[0].split('-');
    return { core: core.split('.').map((p) => Number(p) || 0), pre: rest.length ? rest.join('-').split('.') : [] };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < Math.max(x.core.length, y.core.length); i += 1) {
    const d = (x.core[i] ?? 0) - (y.core[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (!x.pre.length && !y.pre.length) return 0;
  if (!x.pre.length) return 1; // 0.1.9 comes after 0.1.9-rc.1
  if (!y.pre.length) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i += 1) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1; // fewer pieces is older
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) { const d = Number(p) - Number(q); if (d) return d > 0 ? 1 : -1; } else if (pn) return -1; else if (qn) return 1; else if (p !== q) return p > q ? 1 : -1;
  }
  return 0;
}

/** v0.1.10 (QA 4c-14): GitHub caps a release body at 125,000 characters; the app keeps the whole of it (it used to cut at 4,000). */
const MAX_NOTES = 130_000;

/** The installer and its published SHA-512, from a GitHub release. */
export async function readRelease(release, fetchImpl = globalThis.fetch) {
  const version = String(release?.tag_name ?? '').replace(/^v/i, '');
  const assets = release?.assets ?? [];
  const installer = assets.find((a) => /setup.*\.exe$/i.test(a.name));
  const manifest = assets.find((a) => a.name === 'latest.yml');
  if (!version || !installer) return null;
  let sha512 = null;
  if (manifest) {
    const yml = await (await fetchImpl(manifest.browser_download_url)).text();
    // SUPD-1: on the same line only (an empty "sha512:" must not take the next key), and the value must look like a SHA-512 digest in base64 (88 characters)
    // v0.1.10 (QA 4c-7): a value in double or single quotes is the same value, so it is accepted; hex and next-line values still are not
    const found = /^sha512:[ \t]*(["']?)([^\s"']+)\1[ \t]*$/m.exec(yml)?.[2] ?? null;
    sha512 = found && /^[A-Za-z0-9+/]{86}==$/.test(found) ? found : null;
  }
  return { version, notes: String(release.body ?? '').slice(0, MAX_NOTES), url: installer.browser_download_url, size: installer.size, name: installer.name, sha512 };
}

export function createUpdater({ currentVersion, feed = RELEASES_FEED, enabled = () => true, onStatus = () => {}, fetchImpl = globalThis.fetch, spawnImpl = spawn, downloadDir = join(tmpdir(), 'bunny-ai-update'), log = () => {} }) {
  let status = { state: 'idle', current: currentVersion };
  let ready = null; // { path, version }
  let busy = null;
  let timer = null;
  const markerFile = join(downloadDir, 'pending-install.json');
  const set = (patch) => { status = { ...status, ...patch, current: currentVersion }; onStatus(status); };
  const get = guardedFetch(feed, fetchImpl);
  // for the log: fixed words, never an address
  const record = (result) => log(`update check: feed=${isLocalFeed(feed) ? 'local' : 'public'} result=${result}`);

  async function download(release) {
    await mkdir(downloadDir, { recursive: true, mode: 0o700 });
    const target = join(downloadDir, basename(String(release.name))); // SUPD-2: the asset's name is only a file name, never a path
    // Already downloaded and checked on an earlier run: use it.
    if (ready?.version === release.version) return ready.path;
    const res = await get(release.url);
    if (!res.ok || !res.body) throw new Error(`GitHub answered ${res.status} for the installer`);
    // S-UPD: an installer with no published SHA-512 is never installed. The checksum is the only proof it is the one that was released.
    if (!release.sha512) throw new Error('This release has no published checksum (latest.yml with a sha512), so it will not be installed.');
    const hash = createHash('sha512');
    const out = createWriteStream(target);
    let got = 0;
    let lastShown = 0;
    for await (const chunk of res.body) {
      hash.update(chunk);
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = release.size ? Math.floor((got / release.size) * 100) : 0;
      if (pct !== lastShown) { lastShown = pct; set({ state: 'downloading', progress: pct }); }
    }
    await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
    const digest = hash.digest('base64');
    if (digest !== release.sha512) {
      await rm(target, { force: true });
      throw new Error('The downloaded installer did not match its published checksum, so it was thrown away.');
    }
    if (release.size && (await stat(target)).size !== release.size) {
      await rm(target, { force: true });
      throw new Error('The downloaded installer is incomplete.');
    }
    return target;
  }

  /** Ask GitHub, and download a newer version if there is one. */
  function check({ manual = false } = {}) {
    if (busy) return busy;
    busy = (async () => {
      if (!manual && !enabled()) return status;
      set({ state: 'checking', message: null });
      let recorded = false;
      const result = (words) => { recorded = true; return record(words); };
      try {
        const res = await get(feed, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Bunny-AI-updater' } });
        if (res.status === 404) { await result('current'); set({ state: 'none', latest: currentVersion, message: 'No releases are published yet.' }); return status; }
        const limited = rateLimitText(res);
        if (limited) { await result('unreachable'); set({ state: 'error', message: limited }); return status; }
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        const release = await readRelease(await res.json(), get);
        const newer = Boolean(release) && compareVersions(release.version, currentVersion) > 0;
        // only the version's own characters: the name comes from the feed
        await result(newer ? `newer ${/^[0-9A-Za-z.+-]{1,40}/.exec(release.version)?.[0] ?? ''}` : 'current');
        if (!newer) {
          set({ state: 'none', latest: release?.version ?? currentVersion, message: `You have the latest version (${currentVersion}).` });
          return status;
        }
        // S-UPD: refuse before downloading anything when there is no checksum to check it against.
        if (!release.sha512) throw new Error('Release ' + release.version + ' has no published checksum (latest.yml with a sha512), so it will not be installed.');
        set({ state: 'downloading', latest: release.version, notes: release.notes, progress: 0, message: null });
        const path = await download(release);
        ready = { path, version: release.version, sha512: release.sha512 };
        set({ state: 'ready', latest: release.version, progress: 100, message: `Bunny AI ${release.version} is ready. Restart to update.` });
      } catch (err) {
        if (!recorded) await result('unreachable');
        set({ state: 'error', message: `The update check failed: ${err.message}` });
      }
      return status;
    })().finally(() => { busy = null; });
    return busy;
  }

  /**
   * Run the downloaded installer silently. relaunch: start the new version when it is done
   * (Restart to update); without it, the update simply waits for the next start (on quit).
   */
  async function install({ relaunch = true } = {}) {
    if (!ready) return false;
    // S-7 (v0.1.10): the file is hashed again just before it runs, so one swapped after the check (a program with access to the folder) is thrown away, not run
    const hash = createHash('sha512');
    try { for await (const chunk of createReadStream(ready.path)) hash.update(chunk); } catch { hash.update('missing'); }
    if (hash.digest('base64') !== ready.sha512) {
      await rm(ready.path, { force: true });
      ready = null;
      set({ state: 'error', message: 'The downloaded installer changed after it was checked, so it was thrown away and will be downloaded again.' });
      return false;
    }
    // E11: write down what was being installed, so the next start can tell whether it worked (an antivirus or a locked file can stop a silent installer; Bunny has quit by then)
    await mkdir(downloadDir, { recursive: true, mode: 0o700 });
    await writeFile(markerFile, JSON.stringify({ from: currentVersion, to: ready.version, at: new Date().toISOString() }), 'utf8').catch(() => {});
    const args = ['/S', '--updated', ...(relaunch ? ['--force-run'] : [])];
    const child = spawnImpl(ready.path, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    ready = null;
    return true;
  }

  /**
   * E11: at start, did the install that was started last time work? The running version is compared with the one that was being installed; if it is still older, the person is told.
   * Returns 'installed', 'failed' or 'none'. The marker is read once and removed.
   */
  async function checkLastInstall() {
    let marker;
    try { marker = JSON.parse(await readFile(markerFile, 'utf8')); } catch { return 'none'; }
    await rm(markerFile, { force: true });
    // the marker is a file in a folder other programs may write to: only a short version-looking text is used, anything else is ignored
    const to = typeof marker?.to === 'string' && marker.to.length <= 40 && /^v?\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]+)?$/.test(marker.to) ? marker.to : null;
    if (!to) return 'none';
    if (compareVersions(currentVersion, to) >= 0) return 'installed';
    set({ state: 'error', latest: to, message: `The update to ${to} did not install: this is still version ${currentVersion}. A virus checker or a file in use may have stopped it. Bunny will download it again.` });
    return 'failed';
  }

  function start({ firstCheckMs = 15_000 } = {}) {
    checkLastInstall().catch(() => {});
    setTimeout(() => check(), firstCheckMs).unref?.();
    timer = setInterval(() => check(), CHECK_EVERY_MS);
    timer.unref?.();
  }

  return { check, install, start, checkLastInstall, status: () => status, hasUpdate: () => Boolean(ready), stop: () => clearInterval(timer) };
}
