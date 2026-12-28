// Pictures are made smaller in the request only; the stored attachment is never changed.
import { scalePicture } from './documents.js';

/**
 * The longest picture, as a data URL in characters, sent to NVIDIA's hosted address. NOT PROVEN for the models Bunny uses there: the figure
 * comes from the page of a sibling vision model on that service (180 KB), which does not say whether it means the file or the text. Correct it here.
 */
export const PICTURE_DATA_LIMIT = 180_000;
const SIDES = [1568, 1280, 1024];
const QUALITIES = [0.8, 0.7];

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
  const limit = onHost(baseUrl) ? PICTURE_DATA_LIMIT : 0;
  return {
    async fit(messages) {
      if (!limit) return messages;
      const out = [];
      for (const message of messages) {
        if (!Array.isArray(message?.content) || !message.content.some(isPicture)) { out.push(message); continue; }
        const content = [];
        for (const part of message.content) {
          if (!isPicture(part)) { content.push(part); continue; }
          const { url } = part.image_url;
          if (!done.has(url)) done.set(url, await shrink(url, limit, SIDES, scale));
          content.push(done.get(url) === url ? part : { ...part, image_url: { ...part.image_url, url: done.get(url) } });
        }
        out.push({ ...message, content });
      }
      return out;
    },
  };
}
