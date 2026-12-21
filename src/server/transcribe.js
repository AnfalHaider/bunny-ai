/**
 * VOICE-INPUT: hold-to-talk in the desktop window. The browser's own speech service is not reachable from the window (it ends with a network error), so the window records
 * while the mic is held and sends the clip here; the clip goes to ONE connected provider that offers speech-to-text, with the key already stored for it, and the words come back.
 * Nothing is written to disk and nothing is kept: the clip lives in memory for the length of the request. Only the window may ask (a device is refused by the route).
 */

/** Providers that offer an OpenAI-style /audio/transcriptions endpoint, in the order they are tried (the fast, cheap one first). */
export const SPEECH_PROVIDERS = Object.freeze([
  { id: 'groq', model: 'whisper-large-v3-turbo' },
  { id: 'openai', model: 'whisper-1' },
]);
export const NEEDS_PROVIDER_MESSAGE = 'Voice input needs a connected Groq or OpenAI account. Connect one under Providers and the mic will work.';
export const MAX_CLIP_BYTES = 6 * 1024 * 1024;
const MIME_EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };

/** The first connected provider that offers speech-to-text, or null. `list` is the provider registry's list. */
export function speechProvider(list) {
  for (const s of SPEECH_PROVIDERS) {
    const p = list.find((x) => x.id === s.id && x.status === 'connected');
    if (p) return { provider: p, model: s.model };
  }
  return null;
}

const plain = (status) => (status === 401 || status === 403 ? 'The provider did not accept the key. Check it under Providers.'
  : status === 402 ? 'The provider says the account is out of credit.'
  : status === 413 ? 'That clip is too long for the provider. Hold the mic for a shorter time.'
  : status === 429 ? 'The provider is busy or the limit was reached. Try again in a moment.'
  : `The provider could not transcribe that (HTTP ${status}).`);

/**
 * Send one clip. Returns { text, providerName }. Throws an Error with a plain `.message` and a `.code`.
 * @param {{ provider: any, model: string, apiKey: string, audio: Buffer, mime: string, fetchImpl?: typeof fetch, language?: string }} a
 */
export async function transcribe({ provider, model, apiKey, audio, mime, fetchImpl = globalThis.fetch, language = '' }) {
  const type = String(mime ?? '').split(';')[0].trim().toLowerCase();
  const ext = MIME_EXT[type];
  if (!ext) throw Object.assign(new Error('That recording format is not supported.'), { code: 'voice.format' });
  if (!audio?.length) throw Object.assign(new Error('The recording was empty.'), { code: 'voice.empty' });
  if (audio.length > MAX_CLIP_BYTES) throw Object.assign(new Error('That recording is too long. Hold the mic for a shorter time.'), { code: 'voice.tooLong' });
  const base = String(provider.baseUrl || provider.defaultBaseUrl || '').replace(/\/+$/, '');
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `clip.${ext}`);
  form.append('model', model);
  form.append('response_format', 'json');
  if (/^[a-z]{2}$/i.test(language)) form.append('language', language.toLowerCase());
  let res;
  try {
    res = await fetchImpl(`${base}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${apiKey}` }, body: form, signal: AbortSignal.timeout(60_000) });
  } catch {
    throw Object.assign(new Error(`Couldn't reach ${provider.name}. Check the connection and try again.`), { code: 'voice.network' });
  }
  if (!res.ok) throw Object.assign(new Error(plain(res.status)), { code: 'voice.provider', status: res.status });
  const body = await res.json().catch(() => ({}));
  const text = String(body?.text ?? '').trim();
  return { text, providerName: provider.name };
}
