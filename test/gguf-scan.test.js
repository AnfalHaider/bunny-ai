/**
 * F6: a file of the person's own is read once, in blocks, for its sha256 and for long runs of zeros (a copy that was cut short or damaged). Invented files only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { makeGguf } from './helpers-gguf.js';
import { readGguf } from '../src/server/ggufHeader.js';
import { scanFile, damagedWords, ZERO_RUN_LIMIT } from '../src/server/ggufScan.js';

const MiB = 1024 * 1024;
const tmp = async (t) => { const d = await mkdtemp(join(tmpdir(), 'bunny-scan-')); t.after(() => rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); return d; };

/** A GGUF with the tensors given (sizes in MiB), every data byte non-zero, then the byte ranges in `zero` (MiB, relative to the start of the data) set to zero. */
function build(sizesMiB, zero = []) {
  const tensors = sizesMiB.map((m, i) => ({ name: `t${i}`, dims: [(m * MiB) / 4], type: 0 }));
  const file = makeGguf({ tensors, alignment: 32 });
  const dataStart = file.length - sizesMiB.reduce((a, m) => a + m * MiB, 0);
  file.fill(7, dataStart);
  for (const [a, b] of zero) file.fill(0, dataStart + Math.round(a * MiB), dataStart + Math.round(b * MiB));
  return file;
}
async function scanOf(t, buf) {
  const dir = await tmp(t); const f = join(dir, 'm.gguf'); await writeFile(f, buf);
  const facts = await readGguf(f, { mode: 'full', name: 'm.gguf' });
  return { f, facts, got: await scanFile(f, { spans: facts.tensorSpans }), buf };
}

test('F6: the header keeps where each tensor lies in the file', async (t) => {
  const { facts } = await scanOf(t, build([2, 3]));
  assert.equal(facts.tensorSpans.length, 2);
  const [[a0, b0], [a1, b1]] = facts.tensorSpans;
  assert.equal(b0 - a0, 2 * MiB);
  assert.equal(b1 - a1, 3 * MiB);
  assert.ok(a1 >= b0);
});

test('F6: the sha256 is the file\'s, found in the same pass', async (t) => {
  const { got, buf } = await scanOf(t, build([2, 3]));
  assert.equal(got.sha256, createHash('sha256').update(buf).digest('hex'));
  assert.equal(got.size, buf.length);
  assert.equal(got.damaged, false);
});

test('F6: a gap of zeros across two tensors is refused, with its size', async (t) => {
  const { got } = await scanOf(t, build([30, 30], [[10, 50]])); // 40 MiB of zeros from inside the first tensor into the second
  assert.equal(got.damaged, true);
  assert.ok(got.zeroBytes >= 40 * MiB - 64 && got.zeroBytes <= 40 * MiB + 64, `${got.zeroBytes}`);
  assert.match(damagedWords(got.zeroBytes), /^This file is damaged: about \d+ MB of it is empty\. Download it again\.$/);
  assert.match(damagedWords(1.115e9), /about 1\.1 GB of it is empty/);
});

test('F6: a gap that starts in one tensor and runs over its end into the next is refused', async (t) => {
  const { got } = await scanOf(t, build([40, 10], [[20, 44]])); // 24 MiB in the first, 4 in the second: 28 MiB, below the limit: fine
  assert.equal(got.damaged, false);
  const bigger = await scanOf(t, build([40, 10], [[4, 44]])); // 36 MiB in the first, 4 in the second
  assert.equal(bigger.got.damaged, true);
});

test('F6: one whole tensor that is zero from end to end (40 MiB) is accepted', async (t) => {
  const { got } = await scanOf(t, build([4, 40, 4], [[4, 44]]));
  assert.equal(got.damaged, false);
  assert.equal(got.zeroBytes, 0);
});

test('F6: 8 MiB of zeros is accepted', async (t) => {
  const { got } = await scanOf(t, build([30], [[10, 18]]));
  assert.equal(got.damaged, false);
});

test('F6: a zero tensor next to a damaged gap does not excuse the gap', async (t) => {
  const { got } = await scanOf(t, build([36, 4, 36], [[2, 76]])); // from inside t0, over all of t1, into t2
  assert.equal(got.damaged, true);
  assert.ok(got.zeroBytes >= 70 * MiB - 40 * MiB, `${got.zeroBytes}`);
});

test('F6: progress is reported, and a cancel stops the read', async (t) => {
  const dir = await tmp(t); const f = join(dir, 'm.gguf'); await writeFile(f, build([8]));
  const seen = [];
  await scanFile(f, { onProgress: (x) => seen.push(x) });
  assert.ok(seen.length >= 2 && seen.at(-1) === 1 && seen.every((x, i) => i === 0 || x >= seen[i - 1]));
  const ctl = new AbortController();
  await assert.rejects(scanFile(f, { signal: ctl.signal, onProgress: () => ctl.abort() }), (e) => e.name === 'AbortError');
});

test('F6: the limit is 32 MiB', () => { assert.equal(ZERO_RUN_LIMIT, 32 * MiB); });

test('F6: a gap over many whole tensors is refused, by the size of the whole gap', async (t) => {
  const { got } = await scanOf(t, build([10, 10, 10, 10, 10, 10, 10, 10, 10, 10], [[0, 100]]));
  assert.equal(got.damaged, true);
  assert.ok(Math.abs(got.zeroBytes - 100 * MiB) <= 64, `${got.zeroBytes}`);
});

test('F6: one whole zero tensor with under 1 MiB of zeros around it is accepted', async (t) => {
  const { got } = await scanOf(t, build([4, 40, 4], [[3.75, 44.25]])); // the tensor plus 0.25 MiB each side
  assert.equal(got.damaged, false);
});

test('F6: one whole zero tensor plus 1 MiB or more of extra zeros is refused', async (t) => {
  const { got } = await scanOf(t, build([4, 40, 4], [[3, 44]])); // 1 MiB of the tensor before it
  assert.equal(got.damaged, true);
  assert.ok(Math.abs(got.zeroBytes - 41 * MiB) <= 64, `${got.zeroBytes}`);
});

test('F6: a gap over two whole tensors is refused', async (t) => {
  const { got } = await scanOf(t, build([4, 20, 20, 4], [[4, 44]]));
  assert.equal(got.damaged, true);
});

test('F6: two 40 MiB zero tensors side by side are refused', async (t) => {
  const { got } = await scanOf(t, build([4, 40, 40, 4], [[4, 84]]));
  assert.equal(got.damaged, true);
  assert.ok(Math.abs(got.zeroBytes - 80 * MiB) <= 64, `${got.zeroBytes}`);
});
