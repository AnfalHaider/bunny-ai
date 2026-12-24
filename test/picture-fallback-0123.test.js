import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat, isPictureFailure, PICTURE_NOTE } from '../src/server/chat.js';
import { toModelMessage } from '../src/server/attachments.js';

// A picture request that gets no answer (or a 5xx, or a refusal naming the picture) is sent once more without the picture; the person is told; later rounds send none.
const OK = ['data: {"choices":[{"delta":{"content":"Seen only in words."},"finish_reason":"stop"}]}\n\n', 'data: [DONE]\n\n'];
const sseResponse = (frames, status = 200) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const f of frames) c.enqueue(e.encode(f)); c.close(); } }), { status, headers: { 'content-type': 'text/event-stream' } });
/** steps: 'stall' (never answers until aborted), a number (an HTTP status with a JSON error), or 'ok'. */
function script(steps, texts = {}) {
  const bodies = []; let i = 0;
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const step = steps[Math.min(i, steps.length - 1)]; i += 1;
    if (step === 'stall') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    if (typeof step === 'number') return new Response(JSON.stringify({ error: { message: texts[step] ?? 'server error' } }), { status: step, headers: { 'content-type': 'application/json' } });
    return sseResponse(OK);
  };
  return { fetchImpl, bodies };
}
const PIC = 'data:image/png;base64,AAAA';
const withPicture = () => [{ role: 'user', content: [{ type: 'text', text: 'What is in this picture?' }, { type: 'image_url', image_url: { url: PIC } }] }];
const run = async (fetchImpl, over = {}) => { const out = []; const failed = []; for await (const t of streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl, stallMs: 40, retryWaits: [1, 1, 1], sleep: async () => {}, onPictureFailed: (i) => failed.push(i), ...over })) out.push(t); return { text: out.join(''), failed }; };
const hasImage = (b) => JSON.stringify(b.messages).includes('image_url');

test('no answer to a request holding a picture: sent again at once without it, with the note; the person is told once and the reply ends by saying so', async () => {
  const { fetchImpl, bodies } = script(['stall', 'ok']);
  const r = await run(fetchImpl);
  assert.equal(bodies.length, 2); assert.equal(hasImage(bodies[0]), true); assert.equal(hasImage(bodies[1]), false);
  assert.match(JSON.stringify(bodies[1].messages), /could not be sent[\s\S]*Do not describe it/); assert.match(JSON.stringify(bodies[1].messages), /What is in this picture\?/);
  assert.equal(r.failed.length, 1); assert.equal(r.failed[0].code, 'chat.stalled');
  assert.match(r.text, /Seen only in words\./); assert.match(r.text, /I could not see the picture: the provider did not answer when it was sent/);
  assert.equal((r.text.match(/I could not see the picture/g) ?? []).length, 1, 'said once');
});

test('a 503 does the same; a 400 naming the image does too; a 400 that does not, a 401 and a 429 do not', async () => {
  for (const [status, text] of [[503, 'overloaded'], [400, 'invalid image_url content']]) {
    const { fetchImpl, bodies } = script([status, 'ok'], { [status]: text });
    const r = await run(fetchImpl);
    assert.equal(hasImage(bodies[1]), false, String(status)); assert.equal(r.failed.length, 1, String(status));
  }
  for (const [status, text] of [[400, 'bad request: temperature'], [401, 'no key']]) {
    const { fetchImpl, bodies } = script([status], { [status]: text });
    await assert.rejects(run(fetchImpl), String(status)); assert.equal(bodies.length, 1);
  }
  const rate = script([429, 'ok']);
  const r = await run(rate.fetchImpl);
  assert.equal(rate.bodies.length, 2); assert.equal(hasImage(rate.bodies[1]), true, '429: the picture stays and the usual wait applies'); assert.equal(r.failed.length, 0); assert.doesNotMatch(r.text, /could not see the picture/);
  assert.equal(isPictureFailure({ code: 'chat.http', status: 429 }), false);
});

test('if the picture-less request fails too, the usual waits apply and then the error; a working picture turn is unchanged', async () => {
  const { fetchImpl, bodies } = script(['stall', 503, 503, 503, 503]);
  await assert.rejects(run(fetchImpl));
  assert.equal(bodies.length, 5, '1 with the picture, then the usual 4 tries without it');
  const ok = script(['ok']); const r = await run(ok.fetchImpl);
  assert.equal(ok.bodies.length, 1); assert.equal(hasImage(ok.bodies[0]), true); assert.equal(r.failed.length, 0); assert.doesNotMatch(r.text, /could not see/);
});

test('later rounds of the same reply send no picture (a picture a tool brings back is only a note); a call without the hook (a helper) is unchanged', async () => {
  const calls = []; let n = 0;
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body); n += 1;
    if (n === 1) return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    if (n === 2) return sseResponse(['data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"shot","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\n', 'data: [DONE]\n\n']);
    return sseResponse(OK);
  };
  const tools = [{ type: 'function', function: { name: 'shot', description: 'x', parameters: { type: 'object', properties: {} } } }];
  const out = []; for await (const t of streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl, stallMs: 40, retryWaits: [1], sleep: async () => {}, tools, runTool: async () => ({ text: 'ok', images: [PIC] }), onPictureFailed: () => {} })) out.push(t);
  assert.equal(calls.length, 3); assert.ok(!calls.slice(1).some(hasImage), 'neither the retry nor the later round holds a picture');
  assert.match(JSON.stringify(calls[2].messages), /could not be sent/);
  assert.match(out.join(''), /I could not see the picture/);
  const h = script(['stall']); await assert.rejects(streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl: h.fetchImpl, stallMs: 40, retryWaits: [1], sleep: async () => {} }).next(), /did not answer/);
  assert.equal(h.bodies.length, 1, 'no hook and no onRetry: one try, as before');
});

test('a chat that holds the picture: while blocked the saved attachment goes in as words with the "could not be sent" wording, not as a picture', () => {
  const m = { role: 'user', content: 'Look', attachments: [{ kind: 'image', name: 'shot.png', data: PIC, ocr: 'Total 42' }] };
  const normal = toModelMessage(m, { vision: true }); assert.equal(Array.isArray(normal.content), true);
  const blocked = toModelMessage(m, { vision: true, blocked: true });
  assert.equal(typeof blocked.content, 'string'); assert.match(blocked.content, /\[picture attached: shot\.png\. It could not be sent/); assert.match(blocked.content, /Words in it: Total 42/); assert.doesNotMatch(blocked.content, /cannot see pictures/);
  assert.ok(PICTURE_NOTE.includes('You have not seen it'));
});
