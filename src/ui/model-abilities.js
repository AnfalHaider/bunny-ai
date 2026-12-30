/**
 * What each model can do, which job a message is, and which model Auto picks.
 *
 * Abilities come from the provider where it says (OpenRouter publishes input and
 * output modalities) and from the model's name otherwise. "Runs here" is separate
 * from "can": Bunny talks to providers through the chat API, so a model only
 * counts for image / video / speech when its output comes back through chat.
 * Pure functions, no DOM: the server can use them too.
 */
export const JOBS = {
  chat: { label: 'Chat', hint: 'Talk, write, explain', icon: 'message' },
  code: { label: 'Code', hint: 'Models strong at coding and tools', icon: 'code' },
  image: { label: 'Image', hint: 'Make or edit pictures', icon: 'photo' },
  video: { label: 'Video', hint: 'Make short clips', icon: 'movie' },
  see: { label: 'See', hint: 'Understand images and screenshots', icon: 'eye' },
  research: { label: 'Research', hint: 'Long answers with web sources', icon: 'world' },
  speech: { label: 'Speech', hint: 'Writes it, then speaks it with a Windows voice', icon: 'volume' },
};

const has = (re, s) => re.test(s);

/** { abilities: Set<job>, utility: boolean, runs: Set<job> } */
export function modelAbilities(m) {
  const id = `${m.id} ${m.displayName ?? ''}`.toLowerCase();
  const out = new Set((m.outputModalities ?? []).map(String));
  const inp = new Set((m.inputModalities ?? []).map(String));
  const abilities = new Set();
  const runs = new Set();

  // Not chat models at all: embeddings, rerankers, safety classifiers, reward models.
  if (has(/embed|rerank|retriever|guard|safety|moderation|reward|nv-?clip|\bclip\b|parse|ocdr|detector|-pii|nemoretriever/, id)) {
    return { abilities, utility: true, runs, nativeSpeech: false };
  }

  const makesImage = out.has('image') || has(/flux|stable-diffusion|\bsdxl\b|\bsd3|sana|imagen|dall-?e|-image\b|image-gen|nano-banana/, id);
  // Video makers only: cosmos-reason understands video, and "inkling" is not Kling.
  const makesVideo = out.has('video')
    || (has(/\bvideo-?gen|cosmos-?(predict|transfer)|\bwan-?2|\bveo-?\d|\bsora\b|\bkling\b/, id) && !has(/reason/, id));
  const makesSpeech = out.has('audio') || has(/\btts\b|text-to-speech|fastpitch|magpie|lyria|-audio\b/, id);
  if (makesImage) { abilities.add('image'); if (out.has('image')) runs.add('image'); }
  if (makesVideo) abilities.add('video');
  if (makesSpeech) abilities.add('speech');

  // Pure generators (an image or video model without text output) are not chat models.
  // A name that says it is a speech, picture or video maker is believed over the family name: gemini-…-tts and gpt-image-1 are not chat models.
  const saysMaker = has(/(^|[-_./\s])(tts|audio|image|imagen|image-gen|sora|veo-?\d|lyria|dall-?e)([-_./:\s]|$)|text-to-speech/, id);
  const pureGenerator = (makesImage || makesVideo || makesSpeech) && !out.has('text') && (out.size > 0 || saysMaker || !has(/gemini|gpt|omni/, id));
  if (!pureGenerator) {
    abilities.add('chat'); runs.add('chat');
    abilities.add('research'); runs.add('research');
    // Speech runs through any chat model: it writes the words, a Windows voice says them.
    abilities.add('speech'); runs.add('speech');
    if (inp.has('image') || has(/vision|[-_.]vl\b|\bvl[-_]|llava|vila|pixtral|omni|gemma-?[34]|llama-?3\.2-(11|90)b|llama-?4|phi-?[34].*vision|qwen.*vl|gpt-4o|gpt-[45]|gemini|claude|nemotron.*vl|kimi-k2/, id)) {
      abilities.add('see'); runs.add('see');
    }
    if (has(/cod(e|er|estral|ing)|starcoder|devstral|deepseek|qwen-?[23]|qwen.*coder|kimi|glm|gpt-|claude|gemini|mistral-large|nemotron-?(super|ultra)|llama-?(3\.[13]|4)|gpt-oss|minimax|grok/, id)) {
      abilities.add('code'); runs.add('code');
    }
  }
  // nativeSpeech: the model itself makes sound; every other chat model only writes words a Windows voice reads out
  return { abilities, utility: false, runs, nativeSpeech: makesSpeech };
}

const STRONG_TOOLS = /gpt-5|gpt-4|claude|gemini-?[23].*pro|gemini-?3|deepseek-v[34]|kimi-k2|qwen-?3-?coder|qwen-?3-(235|480)|glm-?[45]|minimax|mistral-large|llama-?3\.[13]-(70|405)b|llama-?4|gpt-oss-120b|grok-?[34]|devstral/;
const WEAK_TOOLS = /(^|[^a-z])(nano|mini|flash|lite|small|tiny)([^a-z]|$)|\b([1-9]|[1-3][0-9])b\b|-([1-9]|[1-3][0-9])b\b/;

/** How good a model is likely to be for a job (bigger is better). Heuristic, explainable. */
export function scoreModel(m, job) {
  const id = String(m.id).toLowerCase();
  let score = 0;
  const size = Number(/(\d+(?:\.\d+)?)\s?b\b/.exec(id)?.[1] ?? 0);
  score += Math.min(size, 700) / 10;                       // parameters
  if (m.contextLength) score += Math.min(m.contextLength, 1_000_000) / 100_000;
  const families = [
    [/gpt-5|claude|gemini-?3|gemini-.*pro|grok-?4/, 40],
    [/gemini|gpt-4|deepseek-v[34]|kimi-k2|qwen-?3|glm-?[45]|mistral-large|llama-?4|nemotron-?(super|ultra)|minimax/, 28],
    [/llama-?3\.[13]-70b|gemma-?[34]|qwen-?2\.5|mixtral|gpt-oss/, 16],
  ];
  for (const [re, bonus] of families) if (re.test(id)) { score += bonus; break; }
  if (job === 'code' && /cod(e|er|estral)|devstral|qwen.*coder/.test(id)) score += 15;
  // Code work is a long run of tool calls: a model must be strong at them. Small, "nano", flash and sub-40B models lose the thread.
  if (job === 'code' && STRONG_TOOLS.test(id)) score += 14;
  if (job === 'code' && WEAK_TOOLS.test(id)) score -= 30;
  if (job === 'research' && /reason|think|r1|pro|ultra|super/.test(id)) score += 8;
  if (job === 'image' && /pro|gpt-5/.test(id)) score += 6;
  if (/mini|nano|lite|small|tiny|flash-lite|\b[1-8]b\b/.test(id)) score -= 8;
  if (m.free) score += 2;                                  // a tie goes to the free one
  return score;
}

/** The job a message most likely is. */
export function detectJob(text, { hasImage = false, workMode = 'chat' } = {}) {
  const t = String(text ?? '').toLowerCase();
  if (/\b(video|clip|animation|animate|movie|reel)\b/.test(t) && /\b(make|create|generate|render|produce)\b/.test(t)) return 'video';
  if (/\b(say|speak|read( this)? aloud|voice ?over|text to speech|narrat)/.test(t) && /\b(audio|voice|aloud|speech|narrat)/.test(t)) return 'speech';
  if (/\b(draw|sketch|paint|illustrat|logo|icon|poster|wallpaper|picture|image|photo|render|artwork)\b/.test(t)
    && /\b(make|create|generate|draw|design|paint|give me|produce|render)\b/.test(t)) return 'image';
  if (hasImage) return 'see';
  // W6-19: copying or comparing how a site, a page or a design LOOKS needs eyes, even in Code mode
  // v0.1.10 (QA 4c-4): the thing to copy must follow the verb closely ("copy this website", "match the layout") and not be only a word in a text or code job
  // ("match the regex on the page", "copy the page title into the readme", "clone the website repository" are not picture jobs).
  if (/\b(copy|clone|recreate|re-create|replicate|mimic|match|compare)\s+(?:(?:the|this|that|these|those|my|our|a|an|its|their)\s+)?(?:[\w'-]+\s+){0,2}?(?:site|website|web ?page|webpage|pages|page|landing page|design|layout|look|screenshots?|ui)\b(?!\s+(?:title|titles|text|content|source|url|urls|link|links|code|data|name|names|headings?|html|repo|repository|repositories|api|file|files|folder)\b)/.test(t)) return 'see';
  if (workMode === 'code' || /```|\b(code|function|bug|error|stack trace|refactor|typescript|javascript|python|sql|regex|compile|api|class|repo)\b/.test(t)) return 'code';
  if (/\b(research|latest|news|today|current|sources?|compare|look up|search( the)? (web|internet)|find out)\b/.test(t)) return 'research';
  return 'chat';
}

/** W6-19: one plain line when a picture job goes to a model chosen by hand that cannot see, or null. Auto never needs it: it picks a model that can see. */
export function noEyesWarning({ job, modelAuto, modelName, canSee }) {
  if (job !== 'see' || modelAuto || canSee) return null;
  return `${modelName ?? 'This model'} cannot look at pictures, and this looks like a job that needs that (a page or design to copy or compare). Pick a model that can see, or choose Auto.`;
}

/** Models ordered best-first for a job; only ones that can actually run it here. */
export function rankModels(models, job) {
  return models
    .filter((m) => m.providerId !== 'bunny-local') // LOCAL-MODELS LM-4: a local model is always the person's own pick, never Auto's and never a recommendation
    .filter((m) => !m.unavailable)
    // W6-5: a provider that just refused for rate or usage reasons is left alone until its cool-down ends.
    .filter((m) => !(m.coolingUntil && m.coolingUntil > Date.now()))
    .filter((m) => modelAbilities(m).runs.has(job))
    .map((m) => ({ m, s: scoreModel(m, job) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.m);
}

/** W3-8: Auto starts from the model that answered last, when it is still among those that can do the job; the rest keep their order. */
export function preferLastAnswered(ranked, last) {
  if (!last) return ranked;
  const at = ranked.findIndex((m) => m.providerId === last.providerId && m.id === last.id);
  if (at <= 0) return ranked;
  return [ranked[at], ...ranked.slice(0, at), ...ranked.slice(at + 1)];
}

/** Which jobs have at least one model that can see it through here. */
export function jobAvailability(models) {
  const out = {};
  for (const job of Object.keys(JOBS)) {
    const capable = models.filter((m) => !m.unavailable && modelAbilities(m).abilities.has(job));
    const runnable = capable.filter((m) => modelAbilities(m).runs.has(job));
    out[job] = { capable: capable.length, runnable: runnable.length };
  }
  return out;
}

/** One plain line on why Auto picked a model for a job. */
export function whyPicked(m, job) {
  if (job === 'code') return STRONG_TOOLS.test(String(m?.id ?? '').toLowerCase()) ? 'strong at coding and tool use' : 'the best coding model available here';
  return null;
}

/**
 * v0.1.20 F: Auto in a Code job keeps off models marked 'notReady' (a row's codeState); 'ready' and unknown models stay, ready ones first.
 * If every candidate is not ready it keeps the lot and says so (`none: true`), so Auto is never left without a model; `dropped` says some were left out.
 */
export function codeReadyOnly(ranked) {
  const ok = ranked.filter((m) => m.codeState !== 'notReady');
  if (!ok.length) return { models: ranked, none: ranked.length > 0, dropped: false };
  const ready = ok.filter((m) => m.codeState === 'ready');
  return { models: [...ready, ...ok.filter((m) => m.codeState !== 'ready')], none: false, dropped: ok.length < ranked.length };
}
