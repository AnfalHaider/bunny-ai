import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat, firstByteLimit } from '../src/server/chat.js';
import { waitLimits } from '../src/server/waitLimits.js';

// G5, change 2: the second try of a picture request is smaller. Invented pictures, a made-up provider, a stand-in scaler.
const OK = 'data: {"choices":[{"delta":{"content":"Seen."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const picture = (chars, fill = 'A') => `data:image/png;base64,${fill.repeat(chars - 'data:image/png;base64,'.length)}`;
const scale = async (_bytes, { maxSide }) => ({ data: Buffer.alloc(maxSide === 1024 ? 60_000 : 100_000), width: maxSide, height: maxSide });
const pictures = (body) => body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((p) => p.type === 'image_url').map((p) => p.image_url.url) : []));
/** steps: 'stall', 'ok', or [status, message]. */
async function run(steps, urls) {
  const bodies = []; const failed = [];
  const fetchImpl = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    const step = steps[Math.min(bodies.length - 1, steps.length - 1)];
    if (step === 'stall') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    if (step === 'ok') return new Response(OK, { status: 200 });
    return new Response(JSON.stringify({ error: { message: step[1] } }), { status: step[0] });
  };
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'Look' }, ...urls.map((url) => ({ type: 'image_url', image_url: { url } }))] }];
  let text = '';
  for await (const d of streamChat({ baseUrl: 'http://x', model: 'm', messages, fetchImpl, scale, stallMs: 40, retryWaits: [1, 1, 1], sleep: async () => {}, onPictureFailed: (i) => failed.push(i) })) text += d;
  return { bodies, failed, text };
}

test('no answer, then an answer to the smaller request: nothing is blocked and nothing is said', async () => {
  const { bodies, failed, text } = await run(['stall', 'ok'], [picture(150_000)]);
  assert.equal(bodies.length, 2);
  assert.equal(pictures(bodies[0])[0].length, 150_000, 'the first try is unchanged');
  assert.ok(pictures(bodies[1])[0].length <= 90_000);
  assert.equal(failed.length, 0);
  assert.doesNotMatch(text, /could not see/);
});

test('a refusal that speaks of the number of images keeps only the newest, and the model is told', async () => {
  const { bodies, failed } = await run([[400, 'At most 1 image(s) may be provided in one request.'], 'ok'], [picture(100, 'B'), picture(100, 'C')]);
  assert.equal(bodies.length, 2);
  assert.deepEqual(pictures(bodies[1]), [picture(100, 'C')]);
  assert.match(JSON.stringify(bodies[1].messages), /picture 1 of 2 was left out[^"]*have not seen it/);
  assert.equal(failed.length, 0);
});

test('the smaller request fails too: without pictures, told, with today\'s words', async () => {
  const { bodies, failed, text } = await run([[503, 'busy'], [503, 'busy'], 'ok'], [picture(150_000)]);
  assert.equal(bodies.length, 3);
  assert.deepEqual(pictures(bodies[2]), []);
  assert.equal(failed.length, 1);
  assert.match(text, /I could not see the picture itself: it could not be sent to the provider\./);
});

test('a request that carries pictures waits as long for its first answer as a slow model', () => {
  const messages = [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] }];
  assert.equal(firstByteLimit('m', 30, messages), waitLimits(30).slowFirstMs);
  assert.equal(firstByteLimit('m', 30, [{ role: 'user', content: 'hi' }]), waitLimits(30).firstMs);
  assert.equal(firstByteLimit('m', 30), waitLimits(30).firstMs);
});
