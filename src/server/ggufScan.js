/**
 * Reads a whole model file once, in 1 MiB blocks (never all of it in memory), and in the same pass computes its sha256 and notes runs of zero bytes.
 * A run of 32 MiB or more is the sign of a copy that was cut short or damaged, unless the run is a whole tensor that is zero from end to end (a real model can hold such a tensor).
 * It cannot prove a file whole (only a checksum compared with the publisher's can): damage smaller than the limit, or damage that is not zeros, is not seen.
 */
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';

export const BLOCK_BYTES = 1024 * 1024;
export const ZERO_RUN_LIMIT = 32 * 1024 * 1024;
export const PADDING_LIMIT = 1024 * 1024;

/** First and last non-zero byte of a block, or null when it is all zeros. */
function nonZeroEnds(buf) {
  const n = buf.length;
  let first = 0;
  while (first < n && buf[first] === 0) first += 1;
  if (first === n) return null;
  let last = n - 1;
  while (buf[last] === 0) last -= 1;
  return [first, last];
}

/**
 * @param {string} file
 * @param {{spans?: Array<[number, number]>, signal?: AbortSignal, onProgress?: (fraction:number)=>void, blockBytes?: number}} opts  spans: where each tensor's bytes lie in the file [start, end)
 * @returns {Promise<{sha256:string, size:number, zeroBytes:number, damaged:boolean, pieces:Array<[number,number]>}>} zeroBytes: the total of the refused pieces
 */
export async function scanFile(file, { spans = [], signal = null, onProgress = null, blockBytes = BLOCK_BYTES } = {}) {
  const handle = await open(file, 'r');
  try {
    const size = (await handle.stat()).size;
    const hash = createHash('sha256');
    const runs = []; // [start, end) of every run of zero bytes of 32 MiB or more
    let runStart = null; let pos = 0;
    const closeRun = (end) => { if (runStart !== null && end - runStart >= ZERO_RUN_LIMIT) runs.push([runStart, end]); runStart = null; };
    const buf = Buffer.allocUnsafe(blockBytes);
    while (pos < size) {
      if (signal?.aborted) { const e = new Error('The check was cancelled.'); e.name = 'AbortError'; throw e; }
      const { bytesRead } = await handle.read(buf, 0, blockBytes, pos);
      if (!bytesRead) break;
      const block = buf.subarray(0, bytesRead);
      hash.update(block);
      const ends = nonZeroEnds(block);
      if (ends === null) { if (runStart === null) runStart = pos; } else {
        closeRun(pos + ends[0]); // the zeros before the first data byte end an open run (when none was open, they are too few to matter alone)
        // a run that started in the zeros at the end of this block may go on in the next block
        if (pos + ends[1] + 1 < pos + bytesRead) runStart = pos + ends[1] + 1;
        else runStart = null;
      }
      pos += bytesRead;
      onProgress?.(Math.min(1, pos / size));
      if (pos % (64 * blockBytes) === 0) await new Promise((r) => setImmediate(r)); // other work gets its turn
    }
    closeRun(pos);
    // a run of 32 MiB or more is excused only when it is exactly ONE tensor's span with under 1 MiB of zeros around it (padding); two or more tensors in a run, or more zeros than that, are damage, by the size of the whole run
    const pieces = [];
    for (const [a, b] of runs) {
      const inside = spans.filter(([s0, e0]) => s0 >= a && e0 <= b && e0 > s0);
      const one = inside.length === 1 && (b - a) - (inside[0][1] - inside[0][0]) < PADDING_LIMIT;
      if (!one) pieces.push([a, b]);
    }
    const zeroBytes = pieces.reduce((n, [a, b]) => n + (b - a), 0);
    return { sha256: hash.digest('hex'), size, zeroBytes, damaged: pieces.length > 0, pieces };
  } finally { await handle.close(); }
}

/** "about 1.1 GB of it is empty" (the words for the person; the total of the refused runs). */
export const damagedWords = (bytes) => `This file is damaged: about ${bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`} of it is empty. Download it again.`;
