// Picture fallback: a picture that got no answer stays out of that chat's requests for a while. In memory only (a restart clears it).
// The key is chat + provider address + model: the same model name at another provider is not blocked.
// `from` is the index of the message whose picture did not get through; older pictures were seen, so nothing is said about them.
export const PICTURE_BLOCK_MS = 10 * 60_000;
export function createPictureBlocks({ now = () => Date.now(), ms = PICTURE_BLOCK_MS } = {}) {
  const blocks = new Map();
  const failing = new Map(); // the first message of a run of failed picture messages; an answered picture request ends the run
  const key = (chatId, baseUrl, model) => `${chatId}\n${baseUrl ?? ''}\n${model}`;
  return {
    /** The picture of message `from` did not get through. A second message in a row: every picture from the first one on is held back (`all`). */
    set(chatId, baseUrl, model, from) {
      const k = key(chatId, baseUrl, model); const at = Math.max(0, from | 0);
      const before = failing.get(k);
      const first = Math.min(before ?? at, at); // an earlier message may fail second (edited, or asked again)
      failing.set(k, first);
      blocks.set(k, { until: now() + ms, from: first, all: before !== undefined && before !== at });
    },
    /** A request with pictures was answered. */
    ok(chatId, baseUrl, model) { failing.delete(key(chatId, baseUrl, model)); },
    get(chatId, baseUrl, model) {
      const k = key(chatId, baseUrl, model); const b = blocks.get(k);
      if (!b) return null;
      if (now() >= b.until) { blocks.delete(k); return null; }
      return b;
    },
  };
}
/** How a message is read while a block holds. Older than the failed one: quietly left as words. The failed one (all from it on, after two in a row): marked "not seen". Later ones: normal. */
export function blockMode(block, index) {
  if (!block) return false;
  if (index < block.from) return 'quiet';
  return block.all || index === block.from ? 'marked' : false;
}
