import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamChat, isPictureFailure, PICTURE_NOTE } from '../src/server/chat.js';
import { toModelMessage } from '../src/server/attachments.js';
import { createPictureBlocks, blockMode } from '../src/server/pictureBlock.js';

// A picture request that gets no answer or a 5xx is asked once more WITH the picture; a second failure, or a 400/422 naming the picture, sends it without; the person is told; later rounds send none.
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

test('no answer twice: the same request goes once more WITH the picture, then without it with the note; told once; the reply ends by saying so', async () => {
  const { fetchImpl, bodies } = script(['stall', 'stall', 'ok']);
  const r = await run(fetchImpl);
  assert.equal(bodies.length, 3); assert.equal(hasImage(bodies[0]), true); assert.equal(hasImage(bodies[1]), true, 'once more WITH the picture'); assert.equal(hasImage(bodies[2]), false, 'a second failure cuts it');
  assert.match(JSON.stringify(bodies[2].messages), /could not be sent to the model[\s\S]*Do not describe it/); assert.match(JSON.stringify(bodies[2].messages), /What is in this picture\?/);
  assert.equal(r.failed.length, 1); assert.equal(r.failed[0].code, 'chat.stalled');
  assert.match(r.text, /Seen only in words\./); assert.match(r.text, /I could not see the picture itself: it could not be sent to the provider\./);
  assert.doesNotMatch(r.text, /only had the words/);
  assert.equal((r.text.match(/I could not see the picture itself/g) ?? []).length, 1, 'said once');
});

test('a 503 that recovers on the repeat keeps the picture and says nothing', async () => {
  const { fetchImpl, bodies } = script([503, 'ok']);
  const r = await run(fetchImpl);
  assert.equal(bodies.length, 2); assert.equal(hasImage(bodies[1]), true); assert.equal(r.failed.length, 0); assert.doesNotMatch(r.text, /could not see/);
});

test('two 503s cut it; a 400 naming the image cuts it at once; a 400 that does not, a 401 do not; a 429 keeps it', async () => {
  const two = script([503, 503, 'ok']); const r2 = await run(two.fetchImpl);
  assert.equal(two.bodies.length, 3); assert.equal(hasImage(two.bodies[2]), false); assert.equal(r2.failed.length, 1);
  const refused = script([400, 'ok'], { 400: 'invalid image_url content' }); const r1 = await run(refused.fetchImpl);
  assert.equal(refused.bodies.length, 2); assert.equal(hasImage(refused.bodies[1]), false, 'a repeat cannot help: cut at once'); assert.equal(r1.failed.length, 1);
  for (const [status, text] of [[400, 'bad request: temperature'], [401, 'no key']]) {
    const { fetchImpl, bodies } = script([status], { [status]: text });
    await assert.rejects(run(fetchImpl), String(status)); assert.equal(bodies.length, 1);
  }
  const rate = script([429, 'ok']); const r = await run(rate.fetchImpl);
  assert.equal(rate.bodies.length, 2); assert.equal(hasImage(rate.bodies[1]), true, '429: the picture stays'); assert.equal(r.failed.length, 0); assert.doesNotMatch(r.text, /could not see/);
  assert.equal(isPictureFailure({ code: 'chat.http', status: 429 }), false);
});

test('both tries and the usual waits fail: the error comes out; a working picture turn is unchanged', async () => {
  const { fetchImpl, bodies } = script(['stall', 'stall', 503, 503, 503]);
  await assert.rejects(run(fetchImpl));
  assert.equal(bodies.length, 5, '2 with the picture, then the usual tries without it');
  const ok = script(['ok']); const r = await run(ok.fetchImpl);
  assert.equal(ok.bodies.length, 1); assert.equal(hasImage(ok.bodies[0]), true); assert.equal(r.failed.length, 0); assert.doesNotMatch(r.text, /could not see/);
});

test('words the computer read stay and the line says so; a message inside the block gets the line without a new failure', async () => {
  const a = script(['ok']); const r = await run(a.fetchImpl, { pictureBlocked: true, pictureWords: true, messages: [{ role: 'user', content: 'Look\n\n[picture attached: shot.png. It could not be sent, so you have not seen it.]' }] });
  assert.equal(a.bodies.length, 1); assert.equal(hasImage(a.bodies[0]), false);
  assert.match(r.text, /I could not see the picture itself: it could not be sent to the provider\. I only had the words the computer read from it\./);
  const b = script(['stall', 'stall', 'ok']); const rb = await run(b.fetchImpl, { pictureWords: true });
  assert.match(rb.text, /I only had the words the computer read from it\./);
  const c = script(['ok']); const rc = await run(c.fetchImpl, { messages: [{ role: 'user', content: 'plain' }] });
  assert.doesNotMatch(rc.text, /could not see/);
});

test('later rounds of the same reply send no picture; a call without the hook (a helper) is unchanged', async () => {
  const calls = []; let n = 0;
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body); n += 1;
    if (n <= 2) return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    if (n === 3) return sseResponse(['data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"shot","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\n', 'data: [DONE]\n\n']);
    return sseResponse(OK);
  };
  const tools = [{ type: 'function', function: { name: 'shot', description: 'x', parameters: { type: 'object', properties: {} } } }];
  const out = []; for await (const t of streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl, stallMs: 40, retryWaits: [1], sleep: async () => {}, tools, runTool: async () => ({ text: 'ok', images: [PIC] }), onPictureFailed: () => {} })) out.push(t);
  assert.equal(calls.length, 4); assert.equal(hasImage(calls[1]), true); assert.ok(!calls.slice(2).some(hasImage), 'neither the cut request nor the later round holds a picture');
  assert.match(JSON.stringify(calls[3].messages), /could not be sent/);
  assert.match(out.join(''), /I could not see the picture itself/);
  const h = script(['stall']); await assert.rejects(streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl: h.fetchImpl, stallMs: 40, retryWaits: [1], sleep: async () => {} }).next(), /did not answer/);
  assert.equal(h.bodies.length, 1, 'no hook and no onRetry: one try, as before');
});

test('the block: kept per chat + provider address + model, ends after 10 minutes; older pictures are only left as words, nothing said', () => {
  let t = 1000; const blocks = createPictureBlocks({ now: () => t });
  blocks.set('chat1', 'http://a', 'm1', 4);
  assert.ok(blocks.get('chat1', 'http://a', 'm1'));
  assert.equal(blocks.get('chat1', 'http://b', 'm1'), null, 'the same model name at another provider is not blocked');
  assert.equal(blocks.get('chat1', 'http://a', 'm2'), null, 'a model switch ends it');
  assert.equal(blocks.get('chat2', 'http://a', 'm1'), null, 'another chat is not blocked');
  assert.equal(blockMode(blocks.get('chat1', 'http://a', 'm1'), 3), 'quiet'); assert.equal(blockMode(blocks.get('chat1', 'http://a', 'm1'), 4), 'marked'); assert.equal(blockMode(null, 9), false);
  t += 10 * 60_000 - 1; assert.ok(blocks.get('chat1', 'http://a', 'm1'));
  t += 2; assert.equal(blocks.get('chat1', 'http://a', 'm1'), null, 'after 10 minutes the next picture is tried again');
});

test('a saved picture: marked "could not be sent" from the failing message on; before it, as words only, no claim; the older one that was seen is not called unseen', () => {
  const m = { role: 'user', content: 'Look', attachments: [{ kind: 'image', name: 'shot.png', data: PIC, ocr: 'Total 42' }] };
  const normal = toModelMessage(m, { vision: true }); assert.equal(Array.isArray(normal.content), true);
  const marked = toModelMessage(m, { vision: true, blocked: 'marked' });
  assert.equal(typeof marked.content, 'string'); assert.match(marked.content, /\[picture attached: shot\.png\. It could not be sent/); assert.match(marked.content, /Words in it: Total 42/);
  const quiet = toModelMessage(m, { vision: true, blocked: 'quiet' });
  assert.equal(typeof quiet.content, 'string'); assert.doesNotMatch(quiet.content, /could not be sent|not seen|have not seen/); assert.match(quiet.content, /Total 42/);
  assert.ok(PICTURE_NOTE.includes('You have not seen it'));
});

// the failure is marked from the message whose picture went out, not from the last (words-only) message
test('app.js marks the block from the newest message that holds a picture (source guard)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /const pictureMessage = holdsPicture\(lastUserMessage\) \? lastUserMessage : /);
  assert.match(src, /pictureBlocks\.set\(id, provider\.baseUrl, model, session\.messages\.indexOf\(pictureMessage \?\? lastUserMessage\)\)/);
});

// review (MEDIUM): the block and the notice are set only when the request WITHOUT the picture got an answer
test('a provider outage after the picture was cut out sets no block and no notice; an answer does', async () => {
  const down = script(['stall', 'stall', 503, 503, 503, 503]);
  const failed = []; const out = [];
  await assert.rejects((async () => { for await (const t of streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl: down.fetchImpl, stallMs: 40, retryWaits: [1, 1, 1], sleep: async () => {}, onPictureFailed: (i) => failed.push(i) })) out.push(t); })());
  assert.equal(failed.length, 0, 'nothing answered: the outage is the provider\'s, the picture is not blamed');
  assert.equal(down.bodies.some((b) => !hasImage(b)), true, 'the picture was tried without');
  const up = script(['stall', 'stall', 503, 'ok']); const r = await run(up.fetchImpl);
  assert.equal(r.failed.length, 1, 'the stripped request was answered after one more retry: now it is told');
});

test('a refusal naming the image, then a tools refusal: the outer retry sends no picture, and its answer settles the block once', async () => {
  const { fetchImpl, bodies } = script([400, 'ok'], { 400: 'tools is not supported by this model' });
  let n = 0; const wrapped = async (url, init) => { n += 1; if (n === 1) return new Response(JSON.stringify({ error: { message: 'invalid image_url content' } }), { status: 400, headers: { 'content-type': 'application/json' } }); return fetchImpl(url, init); };
  const failed = []; const out = [];
  const tools = [{ type: 'function', function: { name: 'look', description: 'x', parameters: { type: 'object', properties: {} } } }];
  for await (const t of streamChat({ baseUrl: 'http://x', model: 'm', messages: withPicture(), fetchImpl: wrapped, stallMs: 40, retryWaits: [1], sleep: async () => {}, tools, runTool: async () => 'ok', onPictureFailed: (i) => failed.push(i) })) out.push(t);
  assert.equal(bodies.length, 2, 'the stripped request refused for tools, then the retry without tools (the picture refusal came first, outside this list)');
  for (const b of bodies) assert.equal(hasImage(b), false, 'once cut out, the outer retry does not send it again');
  assert.equal(failed.length, 1, 'told once, when the retry was answered');
});

// review (LOW): a length, token or rate-limit refusal that only mentions image tokens is not the picture's fault
test('a context-length or token refusal that mentions the image is not a picture failure; one about the image itself is', () => {
  const e = (message, status = 400) => ({ code: 'chat.http', status, message });
  for (const m of ['This model\'s maximum context length is 8192 tokens. Your messages (with image tokens) resulted in 9000 tokens.', 'image input exceeds the token limit', 'rate limit reached for image requests', 'prompt is too long: 250000 tokens (image included)', 'quota exceeded for vision']) assert.equal(isPictureFailure(e(m)), false, m);
  for (const m of ['invalid image_url content', 'this model does not support image input', 'image too large (max 5 MB)', 'unsupported picture format']) assert.equal(isPictureFailure(e(m)), true, m);
  assert.equal(isPictureFailure(e('image_url invalid', 422)), true);
});

// review (LOW): a document's own pictures get the "you have not seen it" note while blocked, like a picture of its own
test('a blocked document with pictures: marked pictures say they were not seen; quiet ones stay words only; unblocked ones are shown', () => {
  const doc = { role: 'user', content: 'Summarise', attachments: [{ kind: 'document', label: 'PDF', name: 'rep.pdf', pages: 2, data: 'Text of the report.', pictures: [{ page: 2, data: PIC, ocr: 'Total 40' }] }] };
  const marked = toModelMessage(doc, { vision: true, blocked: 'marked' });
  assert.equal(typeof marked.content, 'string'); assert.match(marked.content, /\[picture 1 in rep\.pdf, page 2\. It could not be sent, so you have not seen it\. Do not describe it or guess what is in it\. Words in it: Total 40\]/); assert.doesNotMatch(marked.content, /shown below/);
  const quiet = toModelMessage(doc, { vision: true, blocked: 'quiet' });
  assert.doesNotMatch(quiet.content, /have not seen it|shown below/); assert.match(quiet.content, /Words in it: Total 40/);
  assert.match(toModelMessage(doc, { vision: true, blocked: true }).content, /you have not seen it/);
  const shown = toModelMessage(doc, { vision: true });
  assert.equal(Array.isArray(shown.content), true); assert.match(shown.content[0].text, /shown below/); assert.doesNotMatch(shown.content[0].text, /have not seen it/);
  assert.doesNotMatch(toModelMessage(doc, { vision: false }).content, /have not seen it/);
});

test('"not allowed in this context" is a picture failure; a context length / window refusal is not', () => {
  const e = (message) => ({ code: 'chat.http', status: 400, message });
  assert.equal(isPictureFailure(e('Image input is not allowed in this context')), true);
  for (const m of ['image too big: exceeds the context length', 'image does not fit the context window', 'context size exceeded by the image']) assert.equal(isPictureFailure(e(m)), false, m);
});
