import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamChat } from '../src/server/chat.js';

// G5, change 4: the cause of a lost picture is kept: the status or "no answer", how many pictures and how large. Never the picture or the provider's words.
const OK = 'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const url = `data:image/png;base64,${'A'.repeat(4000)}`;
async function lost(steps) {
  let n = 0; const failed = [];
  const fetchImpl = async (_u, init) => {
    const step = steps[n]; n += 1;
    if (step === 'stall') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    if (step) return new Response(JSON.stringify({ error: { message: 'image refused for account acct-123' } }), { status: step });
    return new Response(OK, { status: 200 });
  };
  const messages = [{ role: 'user', content: [{ type: 'image_url', image_url: { url } }, { type: 'image_url', image_url: { url } }] }];
  for await (const _ of streamChat({ baseUrl: 'http://x', model: 'm', messages, fetchImpl, scale: async () => null, stallMs: 40, retryWaits: [1, 1, 1], sleep: async () => {}, onPictureFailed: (i) => failed.push(i) })) { /* read */ }
  return failed;
}

test('the failure says the status, or that there was no answer, with the number and size of the pictures and nothing else', async () => {
  const [refused] = await lost([400, 0]);
  assert.deepEqual({ cause: refused.cause, pictures: refused.pictures, kb: refused.kb }, { cause: 'HTTP 400', pictures: 2, kb: 8 });
  assert.doesNotMatch(JSON.stringify(refused), /AAAA|acct-123|refused for/);
  const [silent] = await lost(['stall', 'stall', 0]);
  assert.equal(silent.cause, 'no answer');
});

test('app.js puts the cause in the notice and the server log (source guard)', async () => {
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /onPictureFailed: \(\{ cause, pictures: sent, kb \}\) => \{/);
  assert.match(src, /const why = `\$\{cause\}; \$\{sent\} picture\$\{sent === 1 \? '' : 's'\}, \$\{kb\} KB`;/);
  assert.match(src, /console\.warn\(`pictures: not sent \(\$\{why\}\)`\)/);
  assert.match(src, /text: `The picture could not be sent, so Bunny went on without it\. \(\$\{why\}\)`/);
});
