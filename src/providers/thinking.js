/**
 * W4-13b: the Thinking choice. Which providers take a request field for how hard a model thinks, and what to send. Only providers whose field is
 * known are listed (the Researcher's note, docs/research/thinking-params.md): for any other provider the choice is not offered at all.
 *
 * The levels are the ones every model of that provider takes (Cerebras and Kimi have no "medium"; some models cannot be switched off, so there is no
 * "Off"). "Default" sends nothing. A model that still refuses the field is asked again without it (see refusesThinking in chat.js).
 */
export const THINKING_LEVELS = ['low', 'medium', 'high'];

const effort = (level) => ({ reasoning_effort: level });
const CONTROLS = new Map([
  ['openai', { levels: THINKING_LEVELS, body: effort }],
  ['google', { levels: THINKING_LEVELS, body: effort }],
  ['openrouter', { levels: THINKING_LEVELS, body: (level) => ({ reasoning: { effort: level } }) }],
  ['groq', { levels: THINKING_LEVELS, body: effort }],
  ['xai', { levels: THINKING_LEVELS, body: effort }],
  ['deepseek', { levels: THINKING_LEVELS, body: effort }], // DeepSeek maps medium to high itself
  ['together', { levels: THINKING_LEVELS, body: effort }], // Together maps low and medium to high itself
  ['fireworks', { levels: THINKING_LEVELS, body: effort }],
  ['cerebras', { levels: ['low', 'high'], body: effort }],
  ['moonshot', { levels: ['low', 'high'], body: effort }],
]);

/** The levels a person may choose for this provider ([] when the provider's field is not known). */
export const thinkingLevels = (providerId) => CONTROLS.get(String(providerId))?.levels ?? [];

/** The fields to add to the request, or null (Default, an unknown provider, or a level the provider does not take). */
export function thinkingBody(providerId, level) {
  const control = CONTROLS.get(String(providerId));
  if (!control || !control.levels.includes(level)) return null;
  return control.body(level);
}

/**
 * v0.1.23 A: a cap on thinking for ONE documented model on ONE documented host, chosen by the person in the setting `thinkingCaps`
 * (key "host|model", value a whole number of thinking tokens). Nothing is sent unless the host AND the model are in this table and the value is valid;
 * no other provider, host or model ever gets a field from here.
 * Source (docs.api.nvidia.com/nim/reference/nvidia-nemotron-3-nano-omni-30b-a3b-reasoning-infer, server https://integrate.api.nvidia.com/v1):
 *   request property reasoning_budget, integer, minimum -1, maximum 32768, default 16384: "Maximum number of tokens the model is allowed to use for internal reasoning before the reasoning trace is forced to end."
 *   Not offered: switching thinking off with chat_template_kwargs { enable_thinking: false }. The hosted schema does not declare it (only the self-hosted NIM page does); a probe must show the endpoint takes it first.
 */
const MODEL_CAPS = [
  { host: 'integrate.api.nvidia.com', model: /(^|\/)nemotron-3-nano-omni-30b-a3b-reasoning$/i, min: 0, max: 32768 },
];
export const capKey = (baseUrl, model) => { try { return `${new URL(String(baseUrl)).hostname.toLowerCase()}|${String(model ?? '')}`; } catch { return ''; } };
/** Is this value one a person may save for the setting? (a whole number from 0 to 32768: the documented range of reasoning_budget; "off" is NOT offered until a probe shows the hosted endpoint takes enable_thinking:false) */
export const validCapValue = (v) => Number.isInteger(v) && v >= 0 && v <= 32768;
/** The fields to add to the request, or null (no setting, an unknown host or model, an invalid value). */
export function modelThinkingBody(baseUrl, model, caps) {
  if (!caps || typeof caps !== 'object' || Array.isArray(caps)) return null;
  let host; try { host = new URL(String(baseUrl)).hostname.toLowerCase(); } catch { return null; }
  const entry = MODEL_CAPS.find((c) => c.host === host && c.model.test(String(model ?? '')));
  if (!entry) return null;
  const v = caps[`${host}|${model}`];
  if (!validCapValue(v)) return null;
  return { reasoning_budget: v };
}
/**
 * The fields for ONE retry that thinks less, after thinking used up a whole reply: the lowest level of a provider whose field is known, or a small budget for a documented model.
 * null where nothing is documented. It changes no setting, and never asks for more than the person's own cap.
 */
const RETRY_BUDGET = 1024;
// Models whose page lists reasoning_effort none/low/high (docs.api.nvidia.com, as read by the Tech Lead on 2026-12-29): "low" for the one retry only.
const LOW_EFFORT = [{ host: 'integrate.api.nvidia.com', model: /(^|\/)nemotron-3\.5-super-vl-120b-a12b$/i }];
export function lessThinkingBody(providerId, baseUrl, model, caps) {
  const control = CONTROLS.get(String(providerId));
  if (control) return control.body(control.levels[0]);
  let host; try { host = new URL(String(baseUrl)).hostname.toLowerCase(); } catch { return null; }
  if (LOW_EFFORT.some((c) => c.host === host && c.model.test(String(model ?? '')))) return effort('low');
  if (!MODEL_CAPS.some((c) => c.host === host && c.model.test(String(model ?? '')))) return null;
  const set = caps?.[`${host}|${model}`];
  return { reasoning_budget: validCapValue(set) ? Math.min(set, RETRY_BUDGET) : RETRY_BUDGET };
}
/** The (host|model) pairs a person can set a cap for. */
export const capTargets = () => MODEL_CAPS.map((c) => ({ host: c.host, model: c.model.source }));
