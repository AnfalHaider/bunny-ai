import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createPictureBlocks, blockMode } from '../src/server/pictureBlock.js';
import { streamChat } from '../src/server/chat.js';

// G5, change 3: only the message whose picture failed is held back; two in a row hold back as before.
const where = ['chat', 'http://a', 'm'];
const modes = (blocks, ...indexes) => indexes.map((i) => blockMode(blocks.get(...where), i));

test('after one failure the next message sends its pictures; a Retry of the failed one leaves its own out', () => {
  const blocks = createPictureBlocks();
  blocks.set(...where, 4);
  assert.deepEqual(modes(blocks, 2, 4, 6), ['quiet', 'marked', false]);
});

test('a second failing message in a row holds every later picture back for ten minutes', () => {
  let t = 0; const blocks = createPictureBlocks({ now: () => t });
  blocks.set(...where, 4);
  blocks.set(...where, 6);
  assert.deepEqual(modes(blocks, 2, 4, 6, 8), ['quiet', 'marked', 'marked', 'marked']);
  t += 10 * 60_000;
  assert.equal(blocks.get(...where), null);
});

test('a second failure on an earlier message (edited, or asked again) holds back from that one on', () => {
  const blocks = createPictureBlocks();
  blocks.set(...where, 4);
  blocks.set(...where, 2);
  assert.deepEqual(modes(blocks, 0, 2, 4), ['quiet', 'marked', 'marked']);
});

test('an answered picture request starts the count again, and the failed message stays marked', () => {
  const blocks = createPictureBlocks();
  blocks.set(...where, 4);
  blocks.ok(...where);
  assert.deepEqual(modes(blocks, 4), ['marked']);
  blocks.set(...where, 8);
  assert.deepEqual(modes(blocks, 8, 10), ['marked', false]);
});

test('a picture request that is answered is reported, one without pictures or cut down to words is not', async () => {
  const OK = 'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const count = async (content, statuses = []) => {
    let answered = 0; let n = 0;
    const fetchImpl = async () => { const s = statuses[n]; n += 1; return s ? new Response('{"error":{"message":"busy"}}', { status: s }) : new Response(OK, { status: 200 }); };
    for await (const _ of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content }], fetchImpl, scale: async () => null, retryWaits: [1, 1, 1], sleep: async () => {}, onPictureFailed: () => {}, onPictureAnswered: () => { answered += 1; } })) { /* read */ }
    return answered;
  };
  const withPicture = [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }];
  assert.equal(await count(withPicture), 1);
  assert.equal(await count('hi'), 0);
  assert.equal(await count(withPicture, [503, 503]), 0);
});

test('app.js holds back only what the block says, and reports an answered picture (source guard)', async () => {
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /const pictureHeldBack = pictureBlocked && [^;]*blockMode\(pictureBlock, session\.messages\.indexOf\(lastUserMessage\)\) === 'marked'/);
  assert.match(src, /onPictureAnswered: \(\) => pictureBlocks\.ok\(id, provider\.baseUrl, model\)/);
});
