// Picture fallback: a picture that got no answer stays out of that chat's requests for a while. In memory only (a restart clears it).
// The key is chat + provider address + model: the same model name at another provider is not blocked.
// `from` is the index of the first message whose picture did not get through; older pictures were seen, so nothing is said about them.
export const PICTURE_BLOCK_MS = 10 * 60_000;
export function createPictureBlocks({ now = () => Date.now(), ms = PICTURE_BLOCK_MS } = {}) {
  const blocks = new Map();
  const key = (chatId, baseUrl, model) => `${chatId}\n${baseUrl ?? ''}\n${model}`;
  return {
    set(chatId, baseUrl, model, from) { blocks.set(key(chatId, baseUrl, model), { until: now() + ms, from: Math.max(0, from | 0) }); },
    get(chatId, baseUrl, model) {
      const k = key(chatId, baseUrl, model); const b = blocks.get(k);
      if (!b) return null;
      if (now() >= b.until) { blocks.delete(k); return null; }
      return b;
    },
  };
}
/** How a message is read while a block holds: its picture is marked "not seen" from the failing message on, quietly left as words before it, normal without a block. */
export function blockMode(block, index) { return block ? (index >= block.from ? 'marked' : 'quiet') : false; }
