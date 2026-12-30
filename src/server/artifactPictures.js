// The still pictures of html artifacts: one an artifact, for its newest version, under <id>.png. A private chat's picture stays in memory.
// The list beside them says which version each is of, and which versions were tried without getting one, so none is tried again and again.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const MAX_PICTURE_BYTES = 300 * 1024;
export const MAX_PICTURES = 200;
const ID = /^[a-f0-9-]{36}$/;
const isPng = (b) => Buffer.isBuffer(b) && b.length > 8 && b.length <= MAX_PICTURE_BYTES && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a;

export function createPictureStore({ dir }) {
  const index = join(dir, 'pictures.json');
  const memory = new Map(); // id -> { v, png }, private chats only
  let list = null; // id -> { v, at, png: boolean }
  let turn = Promise.resolve();
  const inTurn = (work) => { const mine = turn.then(work); turn = mine.catch(() => {}); return mine; };
  const file = (id) => join(dir, `${id}.png`);
  const load = async () => { list ??= new Map(Object.entries(await readFile(index, 'utf8').then(JSON.parse).catch(() => ({})))); return list; };
  async function write(target, data) {
    await mkdir(dir, { recursive: true });
    await writeFile(`${target}.${process.pid}.tmp`, data);
    await rename(`${target}.${process.pid}.tmp`, target);
  }
  const save = () => write(index, JSON.stringify(Object.fromEntries(list)));
  let order = 0;

  /** Keep the picture of the artifact's newest version; with none (or one too big), remember that this version has none. */
  const put = (artifact, png, { memoryOnly = false } = {}) => inTurn(async () => {
    const id = String(artifact?.id);
    if (!ID.test(id)) return;
    const v = artifact.versions.length;
    const good = isPng(png);
    await load();
    await rm(file(id), { force: true });
    memory.delete(id);
    if (memoryOnly) {
      if (list.delete(id)) await save();
      memory.set(id, { v, png: good ? png : null });
      return;
    }
    if (good) await write(file(id), png);
    list.set(id, { v, at: `${Date.now()}-${String(order += 1).padStart(6, '0')}`, png: good });
    const kept = [...list].filter(([, e]) => e.png).sort((a, b) => a[1].at.localeCompare(b[1].at));
    for (const [old, entry] of kept.slice(0, Math.max(0, kept.length - MAX_PICTURES))) { await rm(file(old), { force: true }); entry.png = false; }
    await save();
  });

  return {
    put,
    /** A private chat is over: the picture held for it in memory goes. */
    forget: (id) => inTurn(async () => { memory.delete(id); }),
    /** The artifact or its chat is gone: the picture goes, and this version is not pictured again. */
    drop: (artifact, options) => put(artifact, null, options),
    tried: (artifact) => inTurn(async () => (memory.get(artifact.id) ?? (await load()).get(artifact.id))?.v === artifact.versions.length),
    get: (id, v = null) => inTurn(async () => {
      if (!ID.test(String(id))) return null;
      const held = memory.get(id);
      const entry = held ?? (await load()).get(id);
      if (!entry || !entry.png || (v !== null && entry.v !== v)) return null;
      return held ? held.png : readFile(file(id)).catch(() => null);
    }),
  };
}
