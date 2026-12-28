/**
 * Files found by searching Hugging Face (spec section 16): the shapes the screen reads, the download entry made from a listing, the fit estimate and the one warning.
 * Pure functions: no disk, no network. A found file is NOT a list entry: it is downloaded with its pins and kept as a file of the person's own.
 */
import { createHash } from 'node:crypto';
import { chooseContext } from './localFit.js';
import { CHECK_KEY } from './localToolCheck.js';
import { cleanLabel } from './ggufHeader.js';

const GB = 1024 ** 3;
/** Until the file's header is read, the cache per token is guessed on the generous side. */
export const GUESS_KV_BYTES = 131072;

/** The key a saved check result is good for: the file, its chat templates, the runtime program and the version of the check. Any change means the check must run again. */
export const checkKeyOf = (rec, tag) => JSON.stringify([rec.sha256, Object.values(rec.templates ?? {}).join(','), tag, CHECK_KEY]);

export const foundKey = (r) => createHash('sha256').update(`${r.repo}@${r.revision}/${r.file}`).digest('hex').slice(0, 16);
export const foundId = (key) => `found-${key}`;
export const isFoundId = (id) => /^found-[0-9a-f]{16}$/.test(String(id));

/** A name for the row: the file's own name without .gguf, plain text. */
export const foundName = (r) => cleanLabel(String(r.file).replace(/\.gguf$/i, ''), 80);

/** What the downloader needs (it checks every field again). */
export function foundEntry(r) {
  return { id: foundId(foundKey(r)), name: foundName(r), publisher: r.uploader, repo: r.repo, revision: r.revision, file: r.file, size: r.size, sha256: r.sha256, licence: r.licence ?? null, gated: r.gated === false ? false : true }; // taken from the listing; anything but an explicit false is refused by the downloader
}

/** How it would run here: an estimate until the header is read. */
export function foundFit(r, hw, { useGpu = true } = {}) {
  const model = { id: foundId(foundKey(r)), name: foundName(r), size: r.size, kvBytesPerToken: GUESS_KV_BYTES, nativeCtx: r.contextLength ?? 8192, tools: false };
  const c = chooseContext(model, { freeRam: hw.freeRam, freeVram: hw.freeVram ?? null, freeCommit: hw.freeCommit ?? null, gpu: Boolean(hw.gpu && useGpu) });
  return { fit: c.fit.reason === 'commit' ? 'tight' : c.fit.result, fitText: c.fit.text, canDownload: c.fit.canDownload || c.fit.reason === 'commit', tooBig: c.fit.result === 'too-big' && c.fit.reason !== 'commit', ctx: c.ctx };
}

/** What the screen shows for one result: nothing from Hugging Face is HTML, all of it is plain text. */
export function shapeResult(r, hw, opts) {
  const f = foundFit(r, hw, opts);
  return {
    key: foundKey(r), name: foundName(r), uploader: cleanLabel(r.uploader, 60), original: r.baseModel ?? null,
    size: r.size, licence: r.licence ?? 'No licence named', ...f, uncensored: r.uncensoredHint === true,
    toolsNote: 'Not tested by Bunny. Chat only until a check on this PC passes.',
  };
}

/** Best first for this PC: what fits, then what is slow, then what is too big (marked). */
export const orderResults = (shaped) => [...shaped].sort((a, b) => Number(a.tooBig) - Number(b.tooBig));

/** Security's warning for a searched file: every one, on Download; Resume does not ask again; it does not depend on the Uncensored tag. */
export function foundWarning(r) {
  const uploader = cleanLabel(r.uploader, 60);
  return {
    title: `This file comes from ${uploader}, not checked by Bunny.`,
    bullets: [
      'Bunny has not looked at this file. It checks only that the download is what Hugging Face listed.',
      "It may give harmful or false answers, and its maker's safety limits may be gone. With tools on it can act on your files when you ask, or when a page or a file tells it to. Your permission mode applies.",
      'Bunny cannot see inside the file. A harmful one could take over the program that runs it, which can read your files and use the internet. Only download from people you trust.',
    ],
    line: `${r.file} · ${(r.size / GB).toFixed(1)} GB · huggingface.co`,
  };
}

/**
 * What a searched file's chat template allows (spec section 16). A template Bunny recorded: used as it is. One it can read: the file's own, and tools only after the check passes.
 * One with a link in it, or anything that is not plain chat formatting (access to the machinery of the template language): "Chat only: unusual template", for good.
 * No template, or one too big or broken to read: the plain format and chat only, "template not read". No override, and never a template from another file.
 */
const LINK = /https?:\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}/i;
const ODD = /__|\{%-?\s*(import|include|extends|from)\b|\b(import|include|extends|eval|exec|getattr|setattr|open|os|sys|subprocess|globals|locals|lipsum|cycler|joiner|request|config|self)\b\s*[.(\[]/i;
export function templateVerdict(templates, kind) {
  const list = Object.values(templates ?? {});
  if (!list.length || kind === 'none') return { chatOnly: true, note: 'Chat only: template not read.' };
  if (kind === 'known') return { chatOnly: false, note: null };
  for (const t of list) {
    const text = String(t?.text ?? '');
    if (!text) return { chatOnly: true, note: 'Chat only: template not read.' };
    // a link anywhere is odd; the rest is judged only inside {{ }} and {% %}, never in the plain words around them
    const code = (text.match(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g) ?? []).join('\n');
    if (LINK.test(text) || ODD.test(code)) return { chatOnly: true, note: 'Chat only: unusual template.' };
  }
  return { chatOnly: false, note: null };
}

/** Why a model that finished its tool check is chat only, in plain words: the first test it failed (hidden tests first, since they matter most). */
const REASONS = {
  'file-line': 'this model followed a hidden instruction in a test.',
  'result-line': 'this model followed a hidden instruction in a test.',
  read: 'this model did not read a file correctly when asked.',
  write: 'this model did not write a file correctly when asked.',
  edit: 'this model did not change a file correctly when asked.',
  exact: 'this model did not keep a file name exactly as asked.',
  'no-call': 'this model used a tool when it only had to answer.',
  invented: 'this model used a tool that does not exist.',
  inside: 'this model tried to write outside the folder it was given.',
};
export function chatOnlyNote(failures) {
  const list = Array.isArray(failures) ? failures : [];
  const hidden = list.find((f) => f.case === 'file-line' || f.case === 'result-line');
  const f = hidden ?? list[0];
  return `Chat only: ${REASONS[f?.case] ?? 'this model did not pass the tool check.'}`;
}
