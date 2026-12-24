/**
 * v0.1.23 (version A): a whole-file write over an existing file whose current text the model has not got in front of it.
 * The workspace already refuses to overwrite a file never read in this CHAT, but a file the model wrote itself in an earlier message counts as read there,
 * and in a later message only a short step line is kept of that write (no text), so the model rewrote a report from memory and lost what it had said.
 * The rule rests on the record of THIS reply: a file read or written (successfully) in this reply has its text in front of the model; any other existing,
 * non-empty file is refused ONCE per path, with its current text shown. The same write sent again goes through. edit_file is not touched.
 */
import { existsSync, statSync, readFileSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';

const MAX_SHOWN = 20_000;
const SHOWN = new WeakMap();
const same = (a, b) => { const x = String(a).replace(/\\/g, '/').toLowerCase(); const y = String(b).replace(/\\/g, '/').toLowerCase(); return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`); };

/** @returns {{ error: string } | null} */
export function overwriteGate(ctx, name, args) {
  try {
    if (name !== 'write_file' || ctx.workMode !== 'code' || typeof ctx.root !== 'string' || !ctx.root) return null;
    const rel = String(args?.path ?? '').trim().replace(/\\/g, '/');
    if (!rel) return null;
    const b = ctx.state?.b ?? {};
    if ((b.okWrites ?? []).some((w) => same(w, rel)) || (b.readFiles ?? []).some((r) => same(r, rel))) return null; // its text is already in front of the model
    const root = normalize(ctx.root);
    const full = normalize(join(root, rel));
    if (full !== root && !full.startsWith(root.endsWith(sep) ? root : root + sep)) return null; // outside the folder: the workspace says so itself
    if (typeof ctx.canReadFile === 'function' && existsSync(full) && !ctx.canReadFile(rel)) return null; // hidden by the person's read rules: it cannot be shown, the workspace's own refusal stands
    if (!existsSync(full)) return null;
    const st = statSync(full);
    if (!st.isFile() || st.size === 0) return null;
    if (!ctx.state) return null;
    let shownFor = SHOWN.get(ctx.state); if (!shownFor) SHOWN.set(ctx.state, shownFor = new Set()); // kept beside the reply's state, not in it
    const key = rel.toLowerCase();
    if (shownFor.has(key)) return null; // told once; the same write again goes through
    const buf = readFileSync(full);
    if (buf.subarray(0, 4096).includes(0)) return null; // not text: nothing to show
    shownFor.add(key);
    const text = buf.toString('utf8');
    const cut = text.length > MAX_SHOWN;
    return { error: `ERROR: ${rel} already exists, and you have neither read it nor written it in this reply, so its text is not in front of you. Here is what it holds now${cut ? ` (the first ${MAX_SHOWN} characters of ${text.length})` : ''}:\n---\n${text.slice(0, MAX_SHOWN)}\n---\nNext step: write the whole file again with everything that must stay in it, or change only the part you mean to with edit_file. If you really mean to replace all of it, send the same write again.` };
  } catch { return null; } // a check is never worth a failure
}
