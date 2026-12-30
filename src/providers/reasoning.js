/**
 * Which providers ask for a model's earlier thinking to be sent back (`reasoning_content` on the assistant message).
 * DeepSeek (api-docs.deepseek.com/guides/thinking_mode, read 2026-12-30): a request with tools carries it for every earlier turn, or it is a 400.
 * Moonshot's Kimi K3 (platform.kimi.ai/docs/guide/use-kimi-k2-thinking-model, read 2026-12-30): the whole assistant message goes back as it came.
 * No one else is listed, so no other provider is ever sent it.
 */
export const returnsReasoning = (providerId, model) => providerId === 'deepseek'
  || (providerId === 'moonshot' && /(^|\/)kimi-k3/i.test(String(model ?? '')));

/** The longest thinking a chat file keeps (sessions.js). At that length it may be cut, so it is not sent back. */
export const KEPT_THINKING = 40_000;

/** A stored reply as the model reads it, with its thinking only for the provider and model that wrote it. */
export function withReasoning(out, stored, providerId, model) {
  if (stored.role !== 'assistant' || !returnsReasoning(providerId, model) || stored.providerId !== providerId || stored.model !== model) return out;
  if (stored.kind === 'partial' || !stored.thinking || stored.thinking.length >= KEPT_THINKING) return out;
  return { ...out, reasoning_content: stored.thinking };
}

/** DeepSeek's documented switch, for a chat whose earlier turns have no thinking to send back. */
const THINKING_OFF = { thinking: { type: 'disabled' } };
/** What a request to this provider and model does about earlier thinking: null (nothing), or how thinking is switched off where it can be. */
export const reasoningRules = (providerId, model) => (returnsReasoning(providerId, model) ? { off: providerId === 'deepseek' ? THINKING_OFF : null } : null);
export const missesReasoning = (err) => err?.code === 'chat.http' && err.status === 400 && /reasoning_content/.test(String(err.message ?? ''));
