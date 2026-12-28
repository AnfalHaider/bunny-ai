/**
 * The model architectures the pinned runtime (llama.cpp b12760) can run, from its own table (src/llama-arch.cpp, LLM_ARCH_NAMES, read 2026-12-29), with the ones that are not chat
 * models left out: embedding and speech models, the picture-encoder, draft models and OCR models. Used by the search (architecture on the list) and by the header check of a searched file.
 * Change it only with the pin: a new runtime tag means a new list.
 */
export const RUNTIME_TAG = 'b12760';
export const LOCAL_ARCHITECTURES = Object.freeze(new Set([
  'llama', 'llama4', 'deci', 'falcon', 'grok', 'gpt2',
  'gptj', 'gptneox', 'mpt', 'baichuan', 'starcoder', 'refact',
  'bloom', 'stablelm', 'qwen', 'qwen2', 'qwen2moe', 'qwen2vl',
  'sensenova_u1', 'qwen3', 'flint', 'qwen3moe', 'clover_moe', 'qwen3next',
  'qwen3vl', 'qwen3vlmoe', 'qwen35', 'qwen35moe', 'clef', 'vllm-decision2',
  'qwen4exp', 'phi2', 'phi3', 'phimoe', 'plamo', 'plamo2',
  'plamo3', 'codeshell', 'orion', 'internlm2', 'minicpm', 'minicpm3',
  'gemma', 'gemma2', 'gemma3', 'gemma3n', 'gemma4', 'gemma4-assistant',
  'starcoder2', 'mamba', 'mamba2', 'maple', 'jamba', 'falcon-h1',
  'xverse', 'command-r', 'cohere2', 'cohere2moe', 'dbrx', 'olmo',
  'olmo2', 'olmoe', 'muse-glimmer', 'muse-spark', 'openelm', 'arctic',
  'deepseek', 'deepseek2', 'deepseek32', 'deepseek4', 'deepseek41', 'xing4_0',
  'chatglm', 'glm4', 'glm4moe', 'glm-dsa', 'bitnet', 't5',
  'jais', 'jais2', 'nemotron', 'nemotron_h', 'nemotron_h_moe', 'metis16',
  'exaone', 'exaone4', 'exaone-moe', 'rwkv6', 'rwkv6qwen2', 'rwkv7',
  'arwkv7', 'granite', 'granitemoe', 'granitehybrid', 'graniteswitch', 'granite_swa',
  'chameleon', 'plm', 'bailingmoe', 'bailingmoe2', 'bailingmoe3', 'dots1',
  'dots3note', 'arcee', 'afmoe', 'laguna', 'ernie4_5', 'ernie4_5-moe',
  'hunyuan-moe', 'hunyuan-dense', 'hunyuan_vl', 'hy_v3', 'hy_v4', 'hy_v4_flash',
  'smollm3', 'gpt-oss', 'lfm2', 'lfm2moe', 'lfm3', 'zaya1',
  'dream', 'smallthinker', 'llada', 'llada-moe', 'seed_oss', 'grovemoe',
  'apertus', 'minimax-01', 'hrm_text', 'limite', 'minimax-m2', 'minimax-m3',
  'cogvlm', 'rnd1', 'mistral3', 'mistral4', 'mistral-large4', 'mimo2',
  'step35', 'spark2_5', 'maincoder', 'maion-coder', 'kimi-linear', 'kimi-k3',
  'kimi-k31', 'raon1', 'glm5-next', 'talkie', 'mellum', 'nanbeige',
  'k2-horizon', 'beam', 'kolibri1', 'ricursive', 'inkling2', 'inkling2_loop',
  'domynedge',
]));
