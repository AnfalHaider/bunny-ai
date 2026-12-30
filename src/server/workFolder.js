/**
 * Which folders a chat may work in (docs/tl-spec-work-folder.md). A folder that is, or holds, Bunny's data folder, the app's data folder,
 * Windows, the program folders, ProgramData, the person's profile, another profile folder or the folder of profiles is refused, and so is a
 * folder inside Bunny's or the app's own data. The one exception is a chat's own copy of a project, under <data>/worktrees.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { realpath } from 'node:fs/promises';
import { homedir, hostname, networkInterfaces } from 'node:os';
import { dirname, join, parse, resolve, sep } from 'node:path';

export const UNREACHABLE_FOLDER = 'Bunny can\'t find the computer this folder is on. Check that it\'s switched on and connected, then try again.';
export const REFUSED_FOLDER = 'Choose a smaller folder, such as one in your Documents. This one holds Windows, your whole user folder or Bunny\'s own data.';

/** The folders the rule is about. `profiles` is the folder that holds the user profiles: the parent of %PUBLIC%, never of the home folder. */
export function workRoots({ dataDir, electronData = null, env = process.env } = {}) {
  return {
    own: [dataDir, electronData].filter(Boolean),
    held: [env.SystemRoot ?? env.windir, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, env.ProgramData, env.USERPROFILE || homedir()].filter(Boolean),
    profiles: env.PUBLIC ? dirname(env.PUBLIC) : null,
  };
}

/** A network or device spelling that is refused before anything is looked up: looking it up would reach out, or could not be compared. */
export function refusedSpelling(folder) {
  const text = String(folder ?? '').trim().replace(/\//g, '\\');
  if (!text.startsWith('\\\\')) return false;
  const [host = '', share = ''] = text.slice(2).split('\\');
  if (host === '?' || host === '.' || !share) return true; // \\?\ , \\.\ and a bare \\host
  if (share.endsWith('$')) return true; // an administrative share
  return thisPc(host.toLowerCase().replace(/\.+$/, ''));
}

/** One spelling for one address: the short IPv6 form, and an IPv4-mapped one as its IPv4 address. */
function plainAddress(address) {
  let a = String(address).toLowerCase().replace(/%.*$/, '');
  if (!a.includes(':')) return a;
  try { a = new URL(`http://[${a}]`).hostname.slice(1, -1); } catch { return a; }
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(a);
  return mapped ? mapped.slice(1).flatMap((h) => [parseInt(h, 16) >> 8, parseInt(h, 16) & 255]).join('.') : a;
}

/**
 * Whether a network path may lead here: true when an address its host resolves to is a loopback or one of this PC's own (a short or numeric form, another name for it),
 * or when it is written with a port or SSL part. null when the computer cannot be found: that is not a forbidden folder.
 */
async function leadsHere(folder, lookup) {
  const text = String(folder ?? '').trim().replace(/\//g, '\\');
  if (!text.startsWith('\\\\')) return false;
  let host = text.slice(2).split('\\')[0].toLowerCase().replace(/\.+$/, '');
  if (host.includes('@')) return true;
  if (host.endsWith('.ipv6-literal.net')) host = host.slice(0, -'.ipv6-literal.net'.length).replace(/s.*$/, '').replace(/-/g, ':');
  const found = await lookup(host, { all: true }).catch(() => []);
  const own = Object.values(networkInterfaces()).flat().map((n) => plainAddress(n?.address ?? ''));
  return !found.length ? null : found.map((f) => plainAddress(f.address)).some((a) => /^(127\.|0\.)/.test(a) || a === '::1' || a === '::' || own.includes(a));
}

/** This PC, named as a network host: a loopback or own address, or its own name. */
function thisPc(host) {
  const name = hostname().toLowerCase();
  const address = host.replace(/\.ipv6-literal\.net$/, '').replace(/s.*$/, '');
  const own = ['localhost', '::1', '--1', ...Object.values(networkInterfaces()).flat().map((n) => String(n?.address ?? '').toLowerCase())];
  return /^127(\.\d+){3}$/.test(host) || host === name || host.startsWith(`${name}.`) || own.some((a) => host === a || address === a.replace(/:/g, '-').replace(/%.*$/, ''));
}

/** A folder judged for use as a work folder: its spelling, what `look` finds on disk, the spelling of that real path, then the rule. */
export async function judgeFolder(folder, look, roots, lookup = dnsLookup) {
  const refused = { ok: false, refused: true, reason: REFUSED_FOLDER };
  const unreachable = { ok: false, unreachable: true, reason: UNREACHABLE_FOLDER };
  if (refusedSpelling(folder)) return refused;
  const typed = await leadsHere(folder, lookup);
  if (typed !== false) return typed ? refused : unreachable;
  const r = await look(folder);
  if (!r.ok) return r;
  if (refusedSpelling(r.folder)) return refused;
  const real = await leadsHere(r.folder, lookup);
  if (real !== false) return real ? refused : unreachable;
  return (await refusal(r.folder, roots)) ? refused : r;
}

const plain = (p) => resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase();
const within = (child, parent) => child === parent || child.startsWith(`${parent}${sep}`);
const real = async (p) => plain(await realpath(p).catch(() => p));

/** Why this folder (given by its real path) may not be a work folder, or null. */
export async function refusal(realPath, roots) {
  const folder = plain(realPath);
  const own = await Promise.all(roots.own.map(real));
  const copies = await Promise.all(roots.own.map((p) => real(join(p, 'worktrees'))));
  if (copies.some((c) => folder !== c && within(folder, c))) return null;
  if (own.some((p) => within(folder, p) || within(p, folder))) return REFUSED_FOLDER;
  for (const p of await Promise.all(roots.held.map(real))) if (within(p, folder)) return REFUSED_FOLDER;
  if (roots.profiles) {
    const profiles = await real(roots.profiles);
    if (within(profiles, folder) || dirname(folder) === profiles) return REFUSED_FOLDER;
  }
  return null;
}

/** A drive's top folder. */
export const isWholeDrive = (folder) => plain(parse(resolve(String(folder))).root) === plain(folder);
