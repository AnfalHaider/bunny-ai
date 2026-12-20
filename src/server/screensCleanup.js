/**
 * LT-3: the pictures of the screen and of the browser panel that the model took live in <data>/screens/<id>.png.
 * They go when the chat goes, and anything older than 30 days goes at startup. Nothing else ever deleted them.
 */
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const SCREEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SCREEN_URL = /^\/api\/screens\/([a-f0-9-]{36})\.png$/;

/** The picture ids a chat's messages point at (as attachments). */
export function screenIdsOf(messages = []) {
  const ids = new Set();
  for (const m of Array.isArray(messages) ? messages : []) {
    for (const a of Array.isArray(m?.attachments) ? m.attachments : []) {
      const hit = SCREEN_URL.exec(String(a?.data ?? ''));
      if (hit) ids.add(hit[1]);
    }
  }
  return [...ids];
}

/** Delete these pictures. Returns how many files went. */
export async function removeScreens(dir, ids) {
  let n = 0;
  for (const id of ids) {
    if (!/^[a-f0-9-]{36}$/.test(String(id))) continue;
    try { await rm(join(dir, `${id}.png`)); n += 1; } catch { /* already gone */ }
  }
  return n;
}

/** Delete pictures not changed for `maxAge` ms. Returns how many files went. Never throws. */
export async function pruneScreens(dir, { maxAge = SCREEN_MAX_AGE_MS, now = Date.now() } = {}) {
  let n = 0;
  let names = [];
  try { names = await readdir(dir); } catch { return 0; }
  for (const name of names) {
    if (!/^[a-f0-9-]{36}\.png$/.test(name)) continue;
    try {
      const s = await stat(join(dir, name));
      if (now - s.mtimeMs > maxAge) { await rm(join(dir, name), { force: true }); n += 1; }
    } catch { /* gone, or busy: next start */ }
  }
  return n;
}
