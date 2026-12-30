/**
 * LOCAL-MODELS LM-7: will this model fit on this PC? Bunny's estimate, shown before a download and before each start.
 *
 *   need = size + kvBytesPerToken x ctx + 1.5 GB
 *
 * RAM is os.totalmem()/os.freemem(); VRAM comes from `llama-server --list-devices` on the Vulkan build, or is unknown (null), in which case only RAM counts.
 * The fixed overhead and the 0.75 and 0.95 factors are changed from spike S-LM5's measurements, not guessed again. Pure: no I/O.
 */

export const GB = 1024 ** 3;
export const OVERHEAD = 1.5 * GB;
export const FITS_FACTOR = 0.75;
export const TIGHT_FACTOR = 0.95;
export const CONTEXTS = [32768, 16384, 8192];
export const TOOLS_MIN_CTX = 16384;
/** What the first request of a chat in a folder holds, in tokens: the instructions, the tool definitions and the question (measured: 10,651 + 31,315 characters, at about 4 characters a token). */
export const FIRST_FOLDER_CHAT_TOKENS = 10500;

/** The words each result gets on the card. */
export const FIT_TEXT = {
  fits: 'Fits on this PC',
  'fits-gpu': 'Runs on your graphics card',
  tight: 'Fits, but close other apps first',
  slow: 'Part on your graphics card, part in memory: slower',
  'too-big': 'Too big for this PC',
};

/** Windows must be able to promise (commit) the memory a model program writes to; weights that are only mapped from the file do not count. */
export const COMMIT_WORDS = "Windows can't reserve enough memory for this model, though some RAM looks free. Close other apps or restart the PC, then try again.";
export const NO_CARD_WORDS = "This model doesn't fit beside the graphics card, so it runs in memory only.";
export const COMMIT_FIXED = 2 * GB; // the prompt cache (1 GiB) and the buffers (1 GiB)
/**
 * A listed model may carry a measured figure for the fixed part (`commitFixedBytes`, from the frozen list only; never from a file, a header or a search result). It can only raise the
 * need: the larger of it and the generic 2 GiB counts; a missing, non-numeric or smaller value leaves the generic rule as it was.
 */
export const fixedCommit = (model) => {
  const m = typeof model?.commitFixedBytes === 'number' && Number.isFinite(model.commitFixedBytes) ? model.commitFixedBytes : 0;
  return Math.max(COMMIT_FIXED, m);
};
export const commitNeed = (model, ctx, pc) => {
  const { size, kvBytesPerToken = 0 } = model;
  const vram = pc.gpu && Number.isFinite(pc.freeVram) ? Math.max(0, pc.freeVram) : 0;
  return Number(kvBytesPerToken) * ctx + fixedCommit(model) + (pc.gpu ? Math.min(Number(size), vram) : 0);
};
/** A listed model that needs more graphics-card memory than is free (`cardNeedBytes`, measured; frozen list only) is fitted, and started, with the card off. */
export const cardTooSmall = (model, pc) => typeof model?.cardNeedBytes === 'number' && model.cardNeedBytes > 0 && pc.gpu === true && Number.isFinite(pc.freeVram) && pc.freeVram < model.cardNeedBytes;

export const needBytes = ({ size, kvBytesPerToken = 0 }, ctx) => Number(size) + Number(kvBytesPerToken) * ctx + OVERHEAD;

/**
 * The result for one context length.
 * @param {{size:number, kvBytesPerToken?:number}} model
 * @param {number} ctx
 * @param {{freeRam:number, freeVram?:number|null, gpu?:boolean}} pc  gpu: the Vulkan build is the one in use
 * @returns {{result:'fits'|'fits-gpu'|'tight'|'slow'|'too-big', need:number, text:string, canDownload:boolean}}
 */
export function fitFor(model, ctx, pc) {
  const need = needBytes(model, ctx);
  const ram = Math.max(0, Number(pc.freeRam) || 0);
  const vram = pc.gpu && Number.isFinite(pc.freeVram) ? Math.max(0, pc.freeVram) : null;
  let result;
  if (vram !== null) {
    if (need <= FITS_FACTOR * vram) result = 'fits-gpu';
    else if (need <= TIGHT_FACTOR * vram) result = 'tight';
    else if (need <= TIGHT_FACTOR * (ram + vram)) result = 'slow'; // it fits in memory only if part of it stays in RAM
    else result = 'too-big';
  } else if (need <= FITS_FACTOR * ram) result = 'fits';
  else if (need <= TIGHT_FACTOR * ram) result = 'tight';
  else result = 'too-big';
  // the second rule: Windows' free commit. Unreadable: the rule is skipped.
  const freeCommit = Number.isFinite(pc.freeCommit) ? Math.max(0, pc.freeCommit) : null;
  const cNeed = commitNeed(model, ctx, pc);
  const commit = { need: cNeed, free: freeCommit };
  if (freeCommit !== null && result !== 'too-big' && cNeed > freeCommit) return { result: 'too-big', need, text: COMMIT_WORDS, canDownload: false, reason: 'commit', commit };
  return { result, need, text: FIT_TEXT[result], canDownload: result !== 'too-big', commit };
}

export const SSD_SIZE_CAP = 2; // "Use the SSD too": a model file up to this many times the PC's memory may start
export const SSD_CAP_WORDS = "This model is more than twice this PC's memory, so Bunny won't start it. Choose a smaller one.";
export const SSD_BIG_WORDS = 'This model is about as large as this PC\'s memory or larger: answers are very slow, the disk works hard and the PC may stutter.';

/**
 * With "Use the SSD too": the weights are read from the file as needed, so they are not counted as memory the model needs; the context and buffers still are, and so is what Windows
 * must be able to promise. `fileSize` is the file's real size.
 */
export function chooseSsdContext(model, pc, { fileSize, totalRam }) {
  if (totalRam > 0 && fileSize > SSD_SIZE_CAP * totalRam) return { ctx: 8192, tools: false, toolsNote: null, fit: { result: 'too-big', reason: 'size-cap', need: fileSize, text: SSD_CAP_WORDS, canDownload: false } };
  const c = chooseContext({ ...model, size: 0 }, { ...pc, freeCommit: null });
  const need = commitNeed({ ...model, size: fileSize }, c.ctx, pc);
  if (c.fit.result !== 'too-big' && Number.isFinite(pc.freeCommit) && need > Math.max(0, pc.freeCommit)) return { ...c, fit: { result: 'too-big', reason: 'commit', need: c.fit.need, text: COMMIT_WORDS, canDownload: false, commit: { need, free: pc.freeCommit } } };
  return c;
}

/**
 * The context Bunny chooses: 32768 if the model still fits with it, else 16384, else 8192; never above the model's own `nativeCtx`.
 * A chat with tools needs 16384 or more; below that the model is chat-only on this PC.
 * @returns {{ctx:number, fit:object, tools:boolean, toolsNote:string|null}}
 */
export function chooseContext(model, pc0) {
  const cardOff = cardTooSmall(model, pc0);
  const pc = cardOff ? { ...pc0, gpu: false, freeVram: null } : pc0;
  const native = Number(model.nativeCtx) > 0 ? Number(model.nativeCtx) : 8192;
  const options = CONTEXTS.filter((c) => c <= native);
  if (!options.length) options.push(Math.min(native, 8192));
  const fits = options.map((ctx) => ({ ctx, fit: fitFor(model, ctx, pc) }));
  // Bunny's instructions and tools need 16384 or more: the biggest of those that fits comfortably; else 16384 if it is not too big (tight, slow); else what it did before: the biggest comfortable one,
  // else the smallest one that is not too big, else the smallest (too big)
  const comfortable = (o) => o.fit.result === 'fits' || o.fit.result === 'fits-gpu';
  const loadable = (o) => o.fit.result !== 'too-big';
  const roomy = fits.filter((o) => o.ctx >= TOOLS_MIN_CTX);
  const pick = roomy.find(comfortable) ?? [...roomy].reverse().find(loadable)
    ?? fits.find(comfortable) ?? [...fits].reverse().find(loadable) ?? fits[fits.length - 1];
  const tools = model.tools === true && pick.ctx >= TOOLS_MIN_CTX && pick.fit.result !== 'too-big';
  return { ...pick, ...(cardOff ? { cardOff: true } : {}), tools, toolsNote: model.tools === true && pick.ctx < TOOLS_MIN_CTX ? 'Not enough memory for tools on this PC' : null };
}
