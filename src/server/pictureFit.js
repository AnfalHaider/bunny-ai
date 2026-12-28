// Pictures are made smaller in the request only; the stored attachment is never changed.
import { scalePicture } from './documents.js';

/**
 * The longest picture, as a data URL in characters, sent to NVIDIA's hosted address. NOT PROVEN for the models Bunny uses there: the figure
 * comes from the page of a sibling vision model on that service (180 KB), which does not say whether it means the file or the text. Correct it here.
 */
export const PICTURE_DATA_LIMIT = 180_000;
const SIDES = [1568, 1280, 1024];
const QUALITIES = [0.8, 0.7];
const SMALL_SIDES = [1024];
/** A refusal about how many pictures a request may hold. */
const TOO_MANY = /\b(?:too many|number of|max(?:imum)? (?:number )?of)\s+images?\b|\b(?:at most|only|more than|up to|maximum of)\s+(?:\d+|one)\s+images?\b/i;
const leftOut = (which) => `[${which} left out: the provider takes only one picture in a request. You have not seen it. Do not describe it or guess what is in it.]`;

const onHost = (baseUrl) => { try { return new URL(baseUrl).hostname === 'integrate.api.nvidia.com'; } catch { return false; } };
const isPicture = (part) => part?.type === 'image_url' && typeof part.image_url?.url === 'string';

/** The data URL made to fit: the first size and quality that does, else the smallest one reached, else the picture as it is (this computer cannot scale it). */
async function shrink(url, limit, sides, scale) {
  const data = /^data:image\/[\w.+-]+;base64,(.*)$/s.exec(url)?.[1];
  if (url.length <= limit || !data) return url;
  const bytes = Buffer.from(data, 'base64');
  let best = url;
  for (const maxSide of sides) {
    for (const quality of QUALITIES) {
      let out = null;
      try { out = await scale(bytes, { maxSide, quality }); } catch { /* as it is */ }
      if (!out) return best;
      const next = `data:image/jpeg;base64,${Buffer.from(out.data).toString('base64')}`;
      if (next.length < best.length) best = next;
      if (best.length <= limit) return best;
    }
  }
  return best;
}

/** One reply's pictures on their way out: `fit` gives the messages to send. */
export function createPictureSender({ baseUrl, scale = scalePicture }) {
  const done = new Map(); // the same pictures go out round after round: each is scaled once
  const first = { limit: onHost(baseUrl) ? PICTURE_DATA_LIMIT : 0, sides: SIDES, newestOnly: false };
  let now = first;
  async function shape(messages, { limit, sides, newestOnly }) {
    if (!limit && !newestOnly) return messages;
    const total = messages.reduce((n, m) => n + (Array.isArray(m?.content) ? m.content.filter(isPicture).length : 0), 0);
    let at = 0;
    const out = [];
    for (const message of messages) {
      if (!Array.isArray(message?.content) || !message.content.some(isPicture)) { out.push(message); continue; }
      const content = [];
      for (const part of message.content) {
        if (!isPicture(part)) { content.push(part); continue; }
        at += 1;
        if (newestOnly && at < total) { content.push({ type: 'text', text: leftOut(`picture ${at} of ${total} was`) }); continue; }
        const { url } = part.image_url;
        const key = `${limit}\n${url}`;
        if (limit && !done.has(key)) done.set(key, await shrink(url, limit, sides, scale));
        const sent = done.get(key) ?? url;
        content.push(sent === url ? part : { ...part, image_url: { ...part.image_url, url: sent } });
      }
      out.push({ ...message, content });
    }
    return out;
  }
  return {
    fit: (messages) => shape(messages, now),
    /** For the second try of a failed picture request, and the rest of the reply: every picture at half the size, only the newest when their number was refused. Says whether that changes the request. */
    async smaller(err, messages) {
      const before = JSON.stringify(await shape(messages, now));
      now = { limit: PICTURE_DATA_LIMIT / 2, sides: SMALL_SIDES, newestOnly: now.newestOnly || TOO_MANY.test(String(err?.message ?? '')) };
      return JSON.stringify(await shape(messages, now)) !== before;
    },
  };
}
