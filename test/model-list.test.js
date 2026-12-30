// The model list in the chat: readable names, one plain fact line per row, and the order of its parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readableName, uniqueNames, localFacts, onlineFacts, pagesLine, pickerSections } from '../src/ui/model-list.js';

test('a file name is turned into a readable name; other names stay as they are', () => {
  assert.equal(readableName('Mistral-7B-Instruct-v0.3.Q4_K_M.gguf'), 'Mistral 7B');
  assert.equal(readableName('qwen2.5-14b-instruct-q4_k_m.gguf'), 'Qwen2.5 14B');
  assert.equal(readableName('Llama-3.2-3B-Instruct-Q8_0.gguf'), 'Llama 3.2 3B');
  assert.equal(readableName('Phi-3-mini-4k-instruct-q4.gguf'), 'Phi 3 Mini 4K');
  assert.equal(readableName('OpenAI: GPT-4o'), 'OpenAI: GPT-4o');
});

test('the fact line says speed or Free first, then tools, then sees or code', () => {
  assert.equal(localFacts({ fit: 'fits', toolsOk: true }), 'Fast · Can use tools');
  assert.equal(localFacts({ fit: 'fits-gpu', toolsOk: false }), 'Fast · Chat only');
  assert.equal(localFacts({ fit: 'tight', toolsOk: false }), 'Uses most of your memory · Chat only');
  assert.equal(localFacts({ fit: 'slow', toolsOk: true }), 'Slower on this PC · Can use tools');
  assert.equal(onlineFacts({ toolsOk: true }, ['see', 'code']), 'Can use tools · Sees images · Good at code');
  assert.equal(onlineFacts({}, []), '');
  assert.equal(pagesLine(16384), 'Reads about 12 pages at once (16,384 tokens)');
  assert.equal(pagesLine(0), '');
});

const m = (providerId, id, extra = {}) => ({ providerId, providerName: providerId === 'bunny-local' ? 'Bunny local' : providerId, id, ...extra });
const g = (...rows) => rows;
const LOCAL = [g(m('bunny-local', 'own:a', { fit: 'fits' })), g(m('bunny-local', 'own:b', { fit: 'slow' })), g(m('bunny-local', 'own:big', { fit: 'too-big' }))];
const ONLINE = [g(m('groq', 'x', { freeKind: 'free' })), g(m('groq', 'y', { freeKind: 'daily' })), g(m('router', 'z')), g(m('router', 'w', { freeKind: 'free' }))];
const brief = (sections) => sections.map((s) => `${s.heading ?? s.kind}${s.state ? ` (${s.state})` : ''}: ${s.groups.map((x) => x[0].id).join(',')}`);

test('this chat, Auto, your picks, this PC, suggestions, then one group per provider', () => {
  const sections = pickerSections({ groups: [...LOCAL, ...ONLINE], current: { providerId: 'groq', id: 'x' }, favourites: ['w'], recent: ['x', 'y', 'own:a', 'z', 'own:b'], suggested: ['z', 'y', 'w', 'x'], job: 'chat', filtering: false, problems: [] });
  assert.deepEqual(brief(sections), ['This chat: x', 'auto: ', 'Your picks (favourites and recent): w,y,own:a,z', 'On this PC: own:a,own:b', 'Suggested for chat: z,y,w', 'groq (Free models): x,y', 'router (Free and paid): z,w']);
});

test('a chat on this PC gets no online suggestions; a too big model is left out unless the chat is on it; a failing provider is named with no list', () => {
  const on = pickerSections({ groups: [...LOCAL, ...ONLINE], current: { providerId: 'bunny-local', id: 'own:a' }, favourites: [], recent: [], suggested: ['z'], job: 'chat', filtering: false, problems: [{ providerName: 'nvidia', message: 'no answer' }] });
  assert.deepEqual(brief(on).slice(0, 3), ['This chat: own:a', 'auto: ', 'On this PC (1 more): own:b']);
  assert.ok(!brief(on).some((s) => s.startsWith('Suggested')));
  assert.equal(on.at(-1).heading, 'nvidia');
  assert.equal(on.at(-1).bad, 'no answer');
  const big = pickerSections({ groups: LOCAL, current: { providerId: 'bunny-local', id: 'own:big' }, favourites: [], recent: [], suggested: [], job: 'chat', filtering: false, problems: [] });
  assert.deepEqual(brief(big)[0], 'This chat: own:big');
});

test('searching or filtering shows only the groups; on Auto nothing is pinned', () => {
  const found = pickerSections({ groups: [LOCAL[0], ONLINE[0]], current: { providerId: 'groq', id: 'x' }, favourites: ['x'], recent: [], suggested: ['x'], job: 'chat', filtering: true, problems: [] });
  assert.deepEqual(brief(found), ['On this PC: own:a', 'groq (Free models): x']);
  const auto = pickerSections({ groups: ONLINE, current: null, favourites: [], recent: [], suggested: [], job: 'code', filtering: false, problems: [] });
  assert.equal(auto[0].kind, 'auto');
});

test('a chosen sort keeps the online models in one list, in the order given', () => {
  const sections = pickerSections({ groups: ONLINE, current: null, favourites: [], recent: [], suggested: [], job: 'chat', filtering: true, problems: [], sorted: true });
  assert.deepEqual(brief(sections), ['All models: x,y,z,w']);
});

test('the list draws from these, and Effort is a drop-down beside Job', async () => {
  const chat = (await readFile(new URL('../src/ui/chat.js', import.meta.url), 'utf8')).replace(/\r/g, '');
  assert.match(chat, /pickerSections\(/);
  assert.match(chat, /'data-effort': '1'/);
  assert.doesNotMatch(chat, /picker-problems|picker-ctx'|textContent: m\.id,\n/);
});

test('a name that is only the id is written as words, maker and ":free" left out; a provider’s own name stays', () => {
  const say = (id, shown = id) => readableName(shown, id);
  assert.equal(say('nvidia/nemotron-3.5-bolt-e4b'), 'Nemotron 3.5 Bolt E4B');
  assert.equal(say('nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'), 'Nemotron 3 Nano Omni 30B A3B Reasoning');
  assert.equal(say('openai/gpt-oss-120b:free'), 'GPT OSS 120B');
  assert.equal(say('z-ai/glm-4.5v'), 'GLM 4.5v');
  assert.equal(say('llama-3.3-70b-versatile'), 'Llama 3.3 70B Versatile');
  assert.equal(say('qwen2.5-vl:7b'), 'Qwen2.5 VL 7B');
  assert.equal(say('openai/gpt-4o', 'OpenAI: GPT-4o'), 'OpenAI: GPT-4o');
  assert.equal(say('x/y', 'Nemotron Super 49B'), 'Nemotron Super 49B');
});

test('two different models never get the same words', () => {
  const names = uniqueNames([{ id: 'openai/gpt-oss-120b' }, { id: 'openai/gpt-oss-120b:free' }, { id: 'meta/llama-4' }, { id: 'meta-llama/llama-4' }, { id: 'meta/llama-4' }, { id: 'a/solo' }]);
  assert.equal(names.get('openai/gpt-oss-120b'), 'GPT OSS 120B');
  assert.equal(names.get('openai/gpt-oss-120b:free'), 'GPT OSS 120B (free)');
  assert.equal(names.get('meta/llama-4'), 'Llama 4 (meta)');
  assert.equal(names.get('meta-llama/llama-4'), 'Llama 4 (meta-llama)');
  assert.equal(names.get('a/solo'), 'Solo');
});
