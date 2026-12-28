import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/server/chat.js';

// G5, change 1: on the NVIDIA hosted address a large picture is made smaller in the request, and only there. Invented pictures, a made-up provider, a stand-in scaler.
const NVIDIA = 'https://integrate.api.nvidia.com/v1';
const OK = 'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const picture = (chars) => `data:image/png;base64,${'A'.repeat(chars - 'data:image/png;base64,'.length)}`;
const asked = (url) => [{ role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url } }] }];
async function send(baseUrl, url, scale) {
  const bodies = [];
  const fetchImpl = async (_u, init) => { bodies.push(JSON.parse(init.body)); return new Response(OK, { status: 200 }); };
  const messages = asked(url);
  for await (const _ of streamChat({ baseUrl, model: 'm', messages, fetchImpl, scale })) { /* read to the end */ }
  assert.equal(messages[0].content[1].image_url.url, url, 'the stored message is untouched');
  return bodies[0].messages[0].content[1].image_url.url;
}
/** A stand-in scaler: the result is smaller the shorter the long side and the lower the quality. */
const tries = [];
const scale = async (_bytes, { maxSide, quality }) => { tries.push([maxSide, quality]); return { data: Buffer.alloc(maxSide === 1568 ? 200_000 : 100_000 * quality), width: maxSide, height: maxSide }; };

test('over the figure is made smaller for the NVIDIA address, trying each size and quality in turn', async () => {
  tries.length = 0;
  const sent = await send(NVIDIA, picture(180_001), scale);
  assert.match(sent, /^data:image\/jpeg;base64,/);
  assert.ok(sent.length <= 180_000);
  assert.deepEqual(tries, [[1568, 0.8], [1568, 0.7], [1280, 0.8]]);
});

test('under the figure, and any other provider, is sent byte for byte', async () => {
  tries.length = 0;
  assert.equal(await send(NVIDIA, picture(180_000), scale), picture(180_000));
  assert.equal(await send('http://x', picture(400_000), scale), picture(400_000));
  assert.deepEqual(tries, []);
});

test('a computer that cannot scale sends the picture as it is', async () => {
  assert.equal(await send(NVIDIA, picture(400_000), async () => null), picture(400_000));
});
