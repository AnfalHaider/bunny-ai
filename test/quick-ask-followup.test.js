import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOKUP_FAILED_TEXT, LOOKUP_NONE_TEXT, createAnswerer, followUpQuery, hasOwnTopic } from '../electron/quick-ask-answer.js';

// 0.1.19 (QA's B4): a bare follow-up searched its own words ("and tomorrow?"), found nothing relevant, and the bar showed the model's "I cannot browse… open the full app". The follow-up now searches the earlier topic with the new words,
// and when Bunny's own look-up fails or finds nothing the bar says so in its own words (with Try again), never the model's refusal.
const ID = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const frame = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
function server(rounds) {
  const calls = [];
  let n = 0;
  const adminFetch = async (path, init = {}) => {
    calls.push({ path, body: init.body ? JSON.parse(init.body) : null });
    if (path === '/api/sessions') return new Response(JSON.stringify({ id: ID }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (path.endsWith('/quick-reply')) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    const events = rounds[Math.min(n, rounds.length - 1)]; n += 1;
    const enc = new TextEncoder();
    return new Response(new ReadableStream({ start(c) { for (const e of events) c.enqueue(enc.encode(e)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return { adminFetch, messages: () => calls.filter((c) => c.path.endsWith('/messages')), replies: () => calls.filter((c) => c.path.endsWith('/quick-reply')).map((c) => c.body.content) };
}
const collect = () => { const got = []; return { got, emit: (e) => got.push(e) }; };
const refuse = [frame('delta', { text: 'I cannot browse the internet, so I cannot tell you the weather. Open the full app.' }), frame('done', { model: 'm', lookups: 0 })];
const found = [frame('delta', { text: 'Islamabad tomorrow: 26 degrees.' }), frame('done', { model: 'm', lookups: 1 })];

test('followUpQuery: no topic of its own searches the earlier topic plus the new words; its own topic searches its own words; mixed keeps the own topic', () => {
  assert.equal(hasOwnTopic('and tomorrow?'), false);
  assert.equal(hasOwnTopic('what about Lahore?'), true);
  assert.equal(hasOwnTopic('and what about next week'), false);
  // no topic: the earlier topic, its time word replaced by the new one
  assert.equal(followUpQuery('and tomorrow?', 'weather in Islamabad today'), 'weather islamabad tomorrow');
  assert.equal(followUpQuery('how about the weekend?', 'weather in Islamabad today'), 'weather islamabad weekend');
  // no topic and no new time word: the earlier topic as it was
  assert.equal(followUpQuery('and again?', 'weather in Islamabad today'), 'weather islamabad today');
  // its own topic: its own words, the earlier question is not mixed in
  assert.equal(followUpQuery('what about Lahore?', 'weather in Islamabad today'), 'what about Lahore?');
  // mixed (own topic plus a time word): its own words as written
  assert.equal(followUpQuery('and Lahore tomorrow?', 'weather in Islamabad today'), 'and Lahore tomorrow?');
  // the first question, or one with nothing before it: its own words, with the "search the internet" asking taken out
  assert.equal(followUpQuery('and tomorrow?', ''), 'and tomorrow?');
  assert.equal(followUpQuery('weather in Islamabad today, search the internet', ''), 'weather in Islamabad today');
});

test('a bare follow-up in the same bar sends the earlier topic to Bunny\'s look-up; a follow-up with its own topic sends its own words; the retry of the first question is unchanged', async () => {
  const s = server([refuse, found, refuse, found, refuse, found]);
  const bar = createAnswerer({ adminFetch: s.adminFetch, emit: () => {} });
  await bar.ask({ text: 'weather in Islamabad today' });
  await bar.ask({ text: 'and tomorrow?' });
  await bar.ask({ text: 'what about Lahore?' });
  const retries = s.messages().filter((m) => m.body.lookupFirst).map((m) => m.body.lookupQuery);
  assert.deepEqual(retries, ['weather in Islamabad today', 'weather islamabad tomorrow', 'what about Lahore?']);
});

test('a bare follow-up after a follow-up with its own topic searches that newer topic', async () => {
  const s = server([refuse, found, refuse, found, refuse, found]);
  const bar = createAnswerer({ adminFetch: s.adminFetch, emit: () => {} });
  await bar.ask({ text: 'weather in Islamabad today' });
  await bar.ask({ text: 'what about Lahore?' });
  await bar.ask({ text: 'and tomorrow?' });
  assert.equal(s.messages().filter((m) => m.body.lookupFirst).at(-1).body.lookupQuery, 'lahore tomorrow');
});

test('QA B4, deterministic: Bunny\'s own search failed and the model still refuses: the bar says the search did not work, with a Try again card, never "I cannot browse… open the full app"', async () => {
  const failed = [frame('delta', { text: 'I cannot browse the internet. Open the full app.' }), frame('done', { model: 'm', lookups: 1 }), frame('done', { model: 'm', lookups: 1, lookupStatus: 'failed' })];
  const s = server([refuse, failed]);
  const c = collect();
  await createAnswerer({ adminFetch: s.adminFetch, emit: c.emit }).ask({ text: 'weather in Islamabad today' });
  const last = c.got.at(-1);
  assert.equal(last.type, 'error');
  assert.equal(last.kind, 'lookup-failed');
  assert.equal(last.message, LOOKUP_FAILED_TEXT);
  assert.ok(!c.got.some((e) => e.type === 'delta' && /cannot browse|full app/i.test(e.text) && c.got.indexOf(e) > c.got.findLastIndex((x) => x.type === 'restart')), 'the refusal is not shown after the restart');
  assert.equal(c.got.some((e) => e.type === 'needs-window'), false);
  assert.equal(s.messages().length, 2, 'one retry only');
  assert.deepEqual(s.replies(), [LOOKUP_FAILED_TEXT], 'the chat keeps Bunny\'s words, not the refusal');
});

test('the search ran and found nothing, and the model still refuses: "found nothing", also with Try again', async () => {
  const none = [frame('delta', { text: 'As an AI I cannot browse.' }), frame('done', { model: 'm', lookups: 1, lookupText: 'No results.', lookupStatus: 'none' })];
  const s = server([refuse, none]);
  const c = collect();
  await createAnswerer({ adminFetch: s.adminFetch, emit: c.emit }).ask({ text: 'weather in Islamabad today' });
  assert.equal(c.got.at(-1).kind, 'lookup-none');
  assert.equal(c.got.at(-1).message, LOOKUP_NONE_TEXT);
});

test('a failed look-up where the model answered anyway (no refusal) leaves the model\'s answer alone', async () => {
  const fine = [frame('delta', { text: 'Tomorrow in Islamabad is usually warm.' }), frame('done', { model: 'm', lookups: 1, lookupStatus: 'failed' })];
  const s = server([refuse, fine]);
  const c = collect();
  await createAnswerer({ adminFetch: s.adminFetch, emit: c.emit }).ask({ text: 'weather in Islamabad today' });
  assert.equal(c.got.at(-1).type, 'done');
  assert.equal(c.got.some((e) => e.type === 'error'), false);
});

test('"what\'s it like tomorrow?" and "how\'s it going tomorrow" have no topic of their own: the contraction leftovers (s, re, ll...) are filler', () => {
  assert.equal(hasOwnTopic("what's it like tomorrow?"), false);
  assert.equal(hasOwnTopic("how's tomorrow?"), false);
  assert.equal(followUpQuery("what's it like tomorrow?", 'weather in Islamabad today'), 'weather islamabad tomorrow');
});

test('closing the bar starts a new chat with no earlier topic: after reset(), "and tomorrow?" searches its own words, not the previous chat\'s topic', async () => {
  const s = server([refuse, found, refuse, found]);
  const bar = createAnswerer({ adminFetch: s.adminFetch, emit: () => {} });
  await bar.ask({ text: 'weather in Islamabad today' });
  bar.reset();
  await bar.ask({ text: 'and tomorrow?' });
  assert.deepEqual(s.messages().filter((m) => m.body.lookupFirst).map((m) => m.body.lookupQuery), ['weather in Islamabad today', 'and tomorrow?']);
});
