import test from 'node:test';
import assert from 'node:assert/strict';
import { GB, needBytes, fitFor, chooseContext, OVERHEAD, FIT_TEXT } from '../src/server/localFit.js';

// An invented 4 B model: 2.5 GB file, 100 KB of cache per token, native context 40960
const M = { size: 2.5 * GB, kvBytesPerToken: 100 * 1024, nativeCtx: 40960, tools: true };

test('LM-7: need is the file plus the cache for the context plus 1.5 GB', () => {
  assert.equal(needBytes(M, 8192), 2.5 * GB + 100 * 1024 * 8192 + OVERHEAD);
});

test('LM-7: the four results from fixed RAM inputs', () => {
  const need = needBytes(M, 8192);
  assert.equal(fitFor(M, 8192, { freeRam: need / 0.7 }).result, 'fits');
  assert.equal(fitFor(M, 8192, { freeRam: need / 0.9 }).result, 'tight');
  const big = fitFor(M, 8192, { freeRam: need / 0.96 });
  assert.equal(big.result, 'too-big');
  assert.equal(big.canDownload, false, 'Download is disabled, with no override');
  assert.equal(big.text, 'Too big for this PC');
});

test('LM-7: with the graphics card in use, VRAM decides; partly in RAM is Slow; too big for both is Too big', () => {
  const need = needBytes(M, 8192);
  const pc = (vram, ram) => ({ gpu: true, freeVram: vram, freeRam: ram });
  assert.equal(fitFor(M, 8192, pc(need / 0.7, 0)).result, 'fits-gpu');
  assert.equal(fitFor(M, 8192, pc(need / 0.9, 0)).result, 'tight');
  assert.equal(fitFor(M, 8192, pc(need / 2, need)).result, 'slow');
  assert.equal(fitFor(M, 8192, pc(need / 4, need / 4)).result, 'too-big');
  assert.equal(fitFor(M, 8192, { gpu: true, freeVram: null, freeRam: need / 0.7 }).result, 'fits', 'VRAM unknown: RAM only');
});

test('LM-7: the context is 32768 if it fits, else 16384, else 8192, and never above the model\'s own', () => {
  const roomy = chooseContext(M, { freeRam: 64 * GB });
  assert.equal(roomy.ctx, 32768);
  assert.equal(roomy.tools, true);
  const mid = chooseContext(M, { freeRam: needBytes(M, 16384) / 0.7 });
  assert.equal(mid.ctx, 16384);
  const small = chooseContext(M, { freeRam: needBytes(M, 16384) / 0.96 }); // 16384 is too big here, 8192 is loadable
  assert.equal(small.ctx, 8192);
  assert.equal(chooseContext({ ...M, nativeCtx: 8192 }, { freeRam: 64 * GB }).ctx, 8192, 'never above nativeCtx');
});

test('LM-7: tools need 16384 or more; below that the model is chat-only with the reason', () => {
  const small = chooseContext(M, { freeRam: needBytes(M, 16384) / 0.96 });
  assert.equal(small.tools, false);
  assert.equal(small.toolsNote, 'Not enough memory for tools on this PC');
  assert.equal(chooseContext({ ...M, tools: false }, { freeRam: 64 * GB }).tools, false, 'tools only for a family that passed S-LM2');
  assert.equal(chooseContext({ ...M, tools: false }, { freeRam: needBytes(M, 16384) / 0.96 }).toolsNote, null);
});

test('LM-7: every result has its words', () => {
  for (const k of ['fits', 'fits-gpu', 'tight', 'slow', 'too-big']) assert.ok(FIT_TEXT[k]);
});

// A 6.25 GB file with 107,520 bytes of cache a token (the owner's own file), as the app's numbers
const G4 = { size: 6249794528, kvBytesPerToken: 107520, nativeCtx: 131072, tools: true };
const ctxOf = (pc) => chooseContext(G4, pc);

test('F1: with a graphics card that cannot hold the whole model, the context is 16384 (tools on) whenever that loads, not 8192', () => {
  for (const ram of [6, 10, 12, 14, 18]) {
    const got = ctxOf({ gpu: true, freeVram: 3.6 * GB, freeRam: ram * GB });
    assert.equal(got.ctx, 16384, `${ram} GiB RAM`);
    assert.equal(got.tools, true, `${ram} GiB RAM`);
  }
});

test('F1: without a card: 16384 with 10, 12 and 14 GiB free, 32768 with 18; too little RAM keeps what it did', () => {
  for (const ram of [10, 12, 14]) assert.equal(ctxOf({ gpu: false, freeRam: ram * GB }).ctx, 16384, `${ram} GiB`);
  assert.equal(ctxOf({ gpu: false, freeRam: 18 * GB }).ctx, 32768);
  for (const ram of [6, 8]) { const got = ctxOf({ gpu: false, freeRam: ram * GB }); assert.equal(got.fit.result, 'too-big', `${ram} GiB`); assert.equal(got.tools, false); }
});

test('F1: when 16384 is too big the small context stays, with no tools and the reason', () => {
  const got = ctxOf({ gpu: true, freeVram: 3.6 * GB, freeRam: 5 * GB });
  assert.equal(got.ctx, 8192);
  assert.equal(got.tools, false);
  assert.equal(got.toolsNote, 'Not enough memory for tools on this PC');
});

import { fitFor as fitForCommit, chooseContext as chooseCommit, commitNeed, COMMIT_WORDS } from '../src/server/localFit.js';
test('commit rule: plenty of RAM but too little free commit is "too big" with the Windows words; unreadable commit skips the rule; weights that are only mapped are not counted', () => {
  const G = 1024 ** 3;
  const model = { size: 8 * G, kvBytesPerToken: 100_000, nativeCtx: 32768, tools: true };
  const pc = { freeRam: 14.6 * G, freeVram: null, gpu: false };
  // 16384 x 100000 B = 1.5 GiB cache + 2 GiB fixed = 3.5 GiB: fits in 8 GiB of commit although the whole file is bigger than the commit
  assert.ok(Math.abs(commitNeed(model, 16384, pc) - (16384 * 100_000 + 2 * G)) < 1);
  assert.equal(fitForCommit(model, 16384, { ...pc, freeCommit: 8 * G }).reason, undefined);
  // 2 GiB of commit left: not offered, with the words
  const short = fitForCommit(model, 16384, { ...pc, freeCommit: 2 * G });
  assert.equal(short.result, 'too-big'); assert.equal(short.reason, 'commit'); assert.equal(short.text, COMMIT_WORDS); assert.equal(short.canDownload, false);
  // unreadable: skipped
  assert.notEqual(fitForCommit(model, 16384, { ...pc, freeCommit: null }).result, 'too-big');
  // a smaller context step is tried: 8192 x 100000 + 2 GiB = 2.8 GiB fits in 3 GiB
  const c = chooseCommit(model, { ...pc, freeCommit: 3 * G });
  assert.equal(c.ctx, 8192); assert.equal(c.fit.result === 'too-big', false);
  // the card's share counts: the part of the model put on the card is committed too
  assert.ok(commitNeed(model, 16384, { ...pc, gpu: true, freeVram: 6 * G }) - commitNeed(model, 16384, pc) === 6 * G);
  // the RAM rule is unchanged when commit is plentiful
  assert.equal(fitForCommit({ size: 20 * G, kvBytesPerToken: 1000 }, 8192, { ...pc, freeCommit: 100 * G }).result, 'too-big');
});

import { fixedCommit, COMMIT_FIXED, cardTooSmall } from '../src/server/localFit.js';
import { checkLocalList, loadLocalList } from '../src/providers/localList.js';

test('measured commit figure: the larger of it and the generic 2 GiB counts; a missing, small, non-numeric or non-finite value leaves the generic rule exactly as it was', () => {
  const m = { size: 11e9, kvBytesPerToken: 48362 };
  const pc = { gpu: false };
  const generic = commitNeed(m, 16384, pc);
  assert.equal(generic, 48362 * 16384 + COMMIT_FIXED);
  for (const bad of [undefined, null, 'big', NaN, Infinity, -5, 1024, '5368709120', {}]) assert.equal(commitNeed({ ...m, commitFixedBytes: bad }, 16384, pc), generic, String(bad));
  assert.equal(fixedCommit({ commitFixedBytes: 5 * GB }), 5 * GB);
  assert.equal(commitNeed({ ...m, commitFixedBytes: 5 * GB }, 16384, pc), 48362 * 16384 + 5 * GB);
});

test('the two Inkling entries need at least the measured 5.6 GB of commit at 16,384 (memory only), and the list check rejects a bad figure', () => {
  const inkling = loadLocalList().filter((e) => e.id.startsWith('inkling'));
  assert.equal(inkling.length, 2);
  for (const e of inkling) {
    assert.ok(commitNeed(e, 16384, { gpu: false }) >= 5.6 * GB, e.id);
    assert.equal(e.cardNeedBytes, e.size + 6 * GB, 'size + 6 GiB');
  }
  for (const bad of ['5', -1, 1e15, NaN]) {
    const l = JSON.parse(JSON.stringify(loadLocalList())); l[2].commitFixedBytes = bad;
    assert.ok(checkLocalList(l).some((p) => /commitFixedBytes/.test(p)), String(bad));
  }
});

test('a model whose measured card need is more than the card has free is fitted with the card off; with enough card, or without the figure, nothing changes', () => {
  const m = { size: 10 * GB, kvBytesPerToken: 48362, nativeCtx: 1048576, cardNeedBytes: 16 * GB };
  const small = chooseContext(m, { freeRam: 14 * GB, freeVram: 4 * GB, gpu: true });
  assert.equal(small.cardOff, true);
  assert.notEqual(small.fit.result, 'slow');
  assert.notEqual(small.fit.result, 'fits-gpu');
  const big = chooseContext(m, { freeRam: 14 * GB, freeVram: 24 * GB, gpu: true });
  assert.equal(big.cardOff, undefined);
  const without = chooseContext({ ...m, cardNeedBytes: undefined }, { freeRam: 14 * GB, freeVram: 4 * GB, gpu: true });
  assert.equal(without.cardOff, undefined);
  assert.equal(cardTooSmall({ ...m, cardNeedBytes: 'x' }, { gpu: true, freeVram: 1 }), false);
  assert.equal(cardTooSmall(m, { gpu: true, freeVram: null }), false, 'unknown card memory is not guessed');
});
