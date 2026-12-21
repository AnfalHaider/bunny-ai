import assert from 'node:assert/strict';
import test from 'node:test';

import { json, post, startApp } from './helpers.js';

// VOICE-INPUT: the clip goes to one connected provider that offers speech-to-text, with the stored key, in memory only. Fake upstream: a stand-in fetch records what it was sent; an invented clip.
const CLIP = Buffer.from('invented-recording-bytes-not-real-audio').toString('base64');
const stub = (reply = { text: ' hello from the clip ' }, status = 200) => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url: String(url), init }); return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } }); };
  return { calls, fetchImpl };
};

test('no provider with speech-to-text connected: GET says which would enable it, POST answers 409 with the same plain words', async (t) => {
  const w = await startApp(t, { speechFetch: stub().fetchImpl });
  const info = (await json(w.base, '/api/voice')).body;
  assert.equal(info.available, false);
  assert.match(info.message, /Groq or OpenAI/);
  const r = await post(w.base, '/api/voice/transcribe', { audio: CLIP, mime: 'audio/webm' });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'voice.noProvider');
});

test('Groq connected: the clip is sent as multipart to its transcriptions endpoint with the stored key, and the words come back', async (t) => {
  const s = stub();
  const w = await startApp(t, { speechFetch: s.fetchImpl });
  await post(w.base, '/api/providers/groq/connect', { apiKey: 'gsk_1234567890abcdef' });
  assert.deepEqual((await json(w.base, '/api/voice')).body, { available: true, provider: 'Groq' });
  const r = await post(w.base, '/api/voice/transcribe', { audio: CLIP, mime: 'audio/webm;codecs=opus', language: 'en' });
  assert.equal(r.status, 200);
  assert.equal(r.body.text, 'hello from the clip');
  assert.equal(r.body.provider, 'Groq');
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].url, 'https://api.groq.com/openai/v1/audio/transcriptions');
  assert.equal(s.calls[0].init.headers.authorization, 'Bearer gsk_1234567890abcdef');
  const form = s.calls[0].init.body;
  assert.equal(form.get('model'), 'whisper-large-v3-turbo');
  assert.equal(form.get('language'), 'en');
  assert.equal(Buffer.from(await form.get('file').arrayBuffer()).toString(), 'invented-recording-bytes-not-real-audio');
});

test('only OpenAI connected: it is used, with whisper-1', async (t) => {
  const s = stub();
  const w = await startApp(t, { speechFetch: s.fetchImpl });
  await post(w.base, '/api/providers/openai/connect', { apiKey: 'sk-1234567890abcdef' });
  const r = await post(w.base, '/api/voice/transcribe', { audio: CLIP, mime: 'audio/webm' });
  assert.equal(r.status, 200);
  assert.equal(s.calls[0].url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(s.calls[0].init.body.get('model'), 'whisper-1');
});

test('refusals are plain: a wrong key, an unknown format, an empty clip, a clip too long; nothing is sent to a provider for the last three', async (t) => {
  const bad = stub({ error: 'x' }, 401);
  const w = await startApp(t, { speechFetch: bad.fetchImpl });
  await post(w.base, '/api/providers/groq/connect', { apiKey: 'gsk_1234567890abcdef' });
  const r = await post(w.base, '/api/voice/transcribe', { audio: CLIP, mime: 'audio/webm' });
  assert.equal(r.status, 502);
  assert.match(r.body.message, /did not accept the key/);
  const before = bad.calls.length;
  assert.equal((await post(w.base, '/api/voice/transcribe', { audio: CLIP, mime: 'text/html' })).status, 502);
  assert.equal((await post(w.base, '/api/voice/transcribe', { audio: '', mime: 'audio/webm' })).status, 502);
  const big = Buffer.alloc(6 * 1024 * 1024 + 10).toString('base64');
  assert.equal((await post(w.base, '/api/voice/transcribe', { audio: big, mime: 'audio/webm' })).status, 413);
  assert.equal(bad.calls.length, before);
});

test('nothing is written to the data folder by a transcription', async (t) => {
  const { readdir } = await import('node:fs/promises');
  const w = await startApp(t, { speechFetch: stub().fetchImpl });
  await post(w.base, '/api/providers/groq/connect', { apiKey: 'gsk_1234567890abcdef' });
  const list = async () => (await readdir(w.dataDir, { recursive: true })).sort().join('|');
  const before = await list();
  await post(w.base, '/api/voice/transcribe', { audio: CLIP, mime: 'audio/webm' });
  assert.equal(await list(), before);
});
