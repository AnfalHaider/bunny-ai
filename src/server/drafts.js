/**
 * The words of a reply while it is being written, one small file per chat. A reply that ends removes its file.
 * A file found at start belongs to a reply that never ended (Bunny was closed or crashed): its words go into the chat, marked as stopped.
 */
import { logOnce } from './jsonFile.js';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

export const INTERRUPTED = 'Bunny was closed before this reply was finished. Send "continue" to pick up where it stopped.';
export const MAY_HAVE = 'This did not finish: it may already have happened. Check first.';
const EVERY_MS = 1000;
const NOTES_PER_CHAT = 50;
const NOTE_BYTES = 1024;
export const NO_NOTE = 'Bunny could not make a note of this step before running it (too many steps are open in this chat, or the note could not be saved), so it was not run. Tell the person.';
const short = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
/** Only the known fields of a note, each checked: anything else in the file is dropped, and a file that does not fit is ignored. */
function stepOf(raw) {
  if (!raw || typeof raw.unfinished !== 'string' || !raw.unfinished || typeof raw.sig !== 'string' || !/^[0-9a-f]{24}$/.test(raw.sig)) return null;
  return { unfinished: raw.unfinished.slice(0, 200), sig: raw.sig, ...(raw.command === true ? { command: true } : {}) };
}

export function createDrafts(dir, { clean = (words) => words } = {}) {
  const open = new Map(); // chat id -> { data, at, timer, chain }
  const file = (id) => join(dir, `${id}.json`);
  const left = new Set(); // records of ended programs that could not be removed: tried again at the chat's next reply
  let count = 0;
  const write = (id, d) => {
    clearTimeout(d.timer); d.timer = null; d.at = Date.now();
    const body = JSON.stringify({ ...d.data, words: clean(d.data.words) }); // cleaned here, once a write, not at every piece of text
    d.chain = d.chain.then(async () => { await mkdir(dir, { recursive: true }); await writeFile(`${file(id)}.tmp`, body, 'utf8'); await rename(`${file(id)}.tmp`, file(id)); }).catch((err) => logOnce('reply recovery copy', err)); // a draft that cannot be written never stops the reply
    return d.chain;
  };
  return {
    begin(id, meta = {}) {
      for (const path of left) if (path.startsWith(join(dir, `${id}.`))) { try { rmSync(path, { force: true }); left.delete(path); } catch { /* next time */ } }
      const old = open.get(id); clearTimeout(old?.timer);
      const d = { data: { words: '', model: meta.model, providerId: meta.providerId }, at: 0, timer: null, chain: old?.chain ?? Promise.resolve() };
      open.set(id, d);
      return write(id, d);
    },
    /** At most one write a second; the newest words are always written in the end. */
    words(id, text) {
      const d = open.get(id);
      if (!d || d.data.words === text) return;
      d.data.words = text;
      if (Date.now() - d.at >= EVERY_MS) write(id, d);
      else d.timer ??= setTimeout(() => write(id, d), EVERY_MS).unref();
    },
    /** A step that acts outside the PC, noted BEFORE it runs (written at once, so it is on disk when the step acts). One file per call, so
     * calls of parallel helpers do not remove each other's. Returns the key for unnote, or null when it could not be noted: the step must not run then. */
    note(id, step, ext = 'step') {
      const key = `${Date.now().toString(36)}${(count += 1).toString(36)}`;
      let line = String(step.unfinished ?? '').slice(0, 200);
      while (line && Buffer.byteLength(JSON.stringify({ ...step, unfinished: line })) > NOTE_BYTES) line = line.slice(0, -10);
      try {
        mkdirSync(dir, { recursive: true });
        if (readdirSync(dir).filter((n) => n.startsWith(`${id}.`) && !/\.json(\.tmp)?$/.test(n)).length >= NOTES_PER_CHAT) return null;
        writeFileSync(join(dir, `${id}.${key}.${ext}`), JSON.stringify({ ...step, unfinished: line }), 'utf8');
      } catch { return null; }
      return key;
    },
    unnote(id, key) { try { rmSync(join(dir, `${id}.${key}.step`), { force: true }); } catch { /* read at the next start */ } },
    /** A program that keeps running, recorded before it is started; the same cap and the same refusal as a step note. */
    program(id, step) { return this.note(id, step, 'bg'); },
    /** The program ended while Bunny was open, for whatever reason: nothing to say about it later. */
    programEnded(id, key) { const path = join(dir, `${id}.${key}.bg`); try { rmSync(path, { force: true }); } catch { left.add(path); } },
    /** Bunny is closing and asks it to stop. Written at once; a record already gone (a deleted chat) is not made again. */
    programStopped(id, key) { const path = join(dir, `${id}.${key}.bg`); try { writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), stopped: true }), 'utf8'); } catch { /* read as ended unexpectedly, or gone */ } },
    /** The chat is being deleted: its draft and every note of it go. */
    async forget(id) {
      await this.done(id);
      for (const name of await readdir(dir).catch(() => [])) if (name.startsWith(`${id}.`)) await rm(join(dir, name), { force: true }).catch(() => {});
    },
    /** Waits until what was last given is on disk. */
    async settled(id) { const d = open.get(id); if (!d) return; if (d.timer) write(id, d); await d.chain; },
    async done(id) {
      const d = open.get(id);
      if (!d) return;
      open.delete(id); clearTimeout(d.timer);
      await d.chain;
      await rm(file(id), { force: true }).catch(() => {});
    },
    async recover(sessions) {
      const names = await readdir(dir).catch(() => []);
      const read = (name) => readFile(join(dir, name), 'utf8').then(JSON.parse).catch(() => null); // one bad file is dropped, the others are still read
      for (const id of new Set(names.filter((n) => /\.(json|step)$/.test(n)).map((n) => n.split('.')[0]))) {
        try {
          const raw = names.includes(`${id}.json`) ? await read(`${id}.json`) : null;
          const draft = raw && { words: typeof raw.words === 'string' ? raw.words : '', model: short(raw.model, 200) || undefined, providerId: short(raw.providerId, 200) || undefined };
          const steps = [];
          for (const name of names.filter((n) => n.startsWith(`${id}.`) && n.endsWith('.step')).sort()) { const size = (() => { try { const at = lstatSync(join(dir, name)); return at.isFile() ? at.size : Infinity; } catch { return Infinity; } })(); const step = size <= NOTE_BYTES ? stepOf(await read(name)) : null; if (step && steps.length < NOTES_PER_CHAT) steps.push(step); }
          const messages = (await sessions.get(id))?.messages;
          const tail = messages?.at(-1);
          if (!tail) continue;
          const { words, model, providerId } = draft ?? {};
          const text = String(words ?? '').trim();
          const kept = text && messages.slice(-3).some((m) => m.role === 'assistant' && String(m.content).includes(words)); // the reply was saved before the close
          if (kept && !steps.length) continue;
          if (text && !kept) await sessions.append(id, { role: 'assistant', content: words, kind: 'partial', cut: true, model, providerId });
          if (!steps.length && !text && !(tail.role === 'user' || tail.kind === 'tool_call')) continue;
          // Kept as steps, so the model reads them too (error notes are not sent to it); then one note for the person.
          for (const step of steps) await sessions.append(id, { role: 'assistant', kind: 'tool_call', tool: step.unfinished, status: 'failed', content: '', result: MAY_HAVE, ...step, model, providerId });
          const may = steps.map((s) => ` ${s.command ? 'This command' : 'One step'} may not have finished: ${s.unfinished}.`).join('');
          await sessions.append(id, { role: 'assistant', content: steps.length ? `Bunny was closed before this reply was finished.${may} Bunny will not do it again by itself.` : INTERRUPTED, kind: 'error', closed: true, model, providerId });
        } catch { /* this chat's files are dropped */ }
      }
      // Programs that were still running: one line each. Nothing is started, and no process is looked for.
      const unsaid = new Set(); // could not be written into its chat: kept for the next start
      for (const name of names.filter((n) => n.endsWith('.bg')).sort()) {
        const id = name.split('.')[0];
        let raw = null;
        try { const at = lstatSync(join(dir, name)); if (at.isFile() && at.size <= NOTE_BYTES) raw = await read(name); } catch { /* dropped */ }
        const step = stepOf(raw);
        if (!step || !(await sessions.get(id).catch(() => null))) continue;
        const content = raw.stopped === true
          ? `Bunny was closed while this command was still running, and asked it to stop: ${step.unfinished}. It may not have finished.`
          : `Bunny ended unexpectedly while this command was running: ${step.unfinished}. It may not have finished, and it may still be running.`;
        await sessions.append(id, { role: 'assistant', kind: 'error', content, ...step }).catch(() => unsaid.add(name));
      }
      for (const name of names) if (!unsaid.has(name)) await rm(join(dir, name), { force: true }).catch(() => {});
    },
  };
}
