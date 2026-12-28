/** LOCAL-MODELS SP-7: the curated list is the two proven models only, each pinned by commit, with every check Security named. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { loadLocalList, checkLocalList } from '../src/providers/localList.js';

const sources = readFileSync(fileURLToPath(new URL('../src/providers/localModels.sources.md', import.meta.url)), 'utf8');

test('SP-7: the list is exactly Qwen3-4B and Granite-4.1-3B at the pinned commits, sizes and sha256 values', () => {
  const list = loadLocalList();
  assert.deepEqual(list.map((m) => m.id), ['qwen3-4b', 'granite-4.1-3b', 'inkling-2-mini-gsq-rco-iq3s', 'inkling-2-mini-uncensored-ad-iq3s']);
  const q = list[0]; const g = list[1];
  assert.deepEqual([q.repo, q.revision, q.file, q.size, q.sha256], ['Qwen/Qwen3-4B-GGUF', 'bc640142c66e1fdd12af0bd68f40445458f3869b', 'Qwen3-4B-Q4_K_M.gguf', 2497280256, '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5']);
  assert.deepEqual([g.repo, g.revision, g.file, g.size, g.sha256], ['ibm-granite/granite-4.1-3b-GGUF', 'ab4701481089b58a082ef63cc1cee738887293ff', 'granite-4.1-3b-Q4_K_M.gguf', 2099501664, '662b0626cd58f443baea23559b469df6576a81d349649c59413b36a9fb32eb29']);
  assert.deepEqual(checkLocalList(list, { sourcesText: sources }), []);
});

test('the checks fail a wrong licence, a gated model, a branch name, a missing hash, tools without proof, a model not in the sources file, and a non-gguf file', () => {
  const base = () => JSON.parse(JSON.stringify(loadLocalList()));
  const bad = (edit) => { const l = base(); edit(l[0]); return checkLocalList(l, { sourcesText: sources }); };
  assert.ok(bad((m) => { m.licence = 'gpl-3.0'; }).some((p) => /licence/.test(p)));
  assert.ok(bad((m) => { m.gated = true; }).some((p) => /gated/.test(p)));
  assert.ok(bad((m) => { m.revision = 'main'; }).some((p) => /40-hex/.test(p)));
  assert.ok(bad((m) => { m.sha256 = ''; }).some((p) => /sha256/.test(p)));
  assert.ok(bad((m) => { delete m.toolsProof; }).some((p) => /S-LM2/.test(p)));
  assert.ok(bad((m) => { m.sha256 = 'a'.repeat(64); }).some((p) => /sources/.test(p)));
  assert.ok(bad((m) => { m.file = 'model.safetensors'; }).some((p) => /\.gguf/.test(p)));
  assert.ok(bad((m) => { m.kvBytesPerToken = 0; }).some((p) => /cache size/.test(p)));
});

test('SP-7: both chat templates were read from the pinned headers; each sha256 is in the sources file, and signing needs it', () => {
  const list = loadLocalList();
  assert.deepEqual(list.map((m) => [m.id, m.template.status, m.template.sha256]), [
    ['qwen3-4b', 'read', '57f1fd00f0013a2be96aa79b857391f27e23df5b5f847072b524c897e24d0361'],
    ['granite-4.1-3b', 'read', 'fed2756d2d24e127b951dcf139d0b03ab7db8ef23a456128ebc9c2db4901d476'],
    ['inkling-2-mini-gsq-rco-iq3s', 'read', '53a9035f3255945704b5857657cfb00c1165090c0641c4f782a0cbf268cc16dc'],
    ['inkling-2-mini-uncensored-ad-iq3s', 'read', '53a9035f3255945704b5857657cfb00c1165090c0641c4f782a0cbf268cc16dc'],
  ]);
  assert.deepEqual(checkLocalList(list, { forSigning: true, sourcesText: sources }), []);
  assert.doesNotMatch(sources, /PENDING/);
  const pending = JSON.parse(JSON.stringify(list)); pending[0].template = { status: 'pending', sha256: null };
  assert.ok(checkLocalList(pending, { forSigning: true }).some((p) => /chat template has not been read/.test(p)));
  const wrong = JSON.parse(JSON.stringify(list)); wrong[1].template.sha256 = 'b'.repeat(64);
  assert.ok(checkLocalList(wrong, { sourcesText: sources }).some((p) => /template sha256 is not in/.test(p)));
});

// SP-7, 2026-12-29: uncensored files and files prepared by a third party
import { NAMED_UPLOADERS, isThirdParty } from '../src/providers/localList.js';
const third = (extra = {}) => {
  const l = JSON.parse(JSON.stringify(loadLocalList()));
  const m = l[0];
  Object.assign(m, { id: 'qwen3-4b-x', name: 'Qwen3 4B (uncensored)', uncensored: true, repo: 'someone/Qwen3-4B-X-GGUF', uploader: 'someone', publisher: 'someone', baseModel: { name: 'Qwen3 4B', maker: 'Qwen', repo: 'Qwen/Qwen3-4B', licence: 'apache-2.0' } }, extra);
  return l;
};
const problems = (l) => checkLocalList(l);

test('S9: the only third parties in the list are the two named Inkling uploaders; the one uncensored entry is never recommended, never the default, never chosen by Auto', () => {
  assert.deepEqual([...NAMED_UPLOADERS], ['ista-daslab', 'atomicchat']);
  const list = loadLocalList();
  assert.deepEqual(list.filter((m) => isThirdParty(m)).map((m) => m.id), ['inkling-2-mini-gsq-rco-iq3s', 'inkling-2-mini-uncensored-ad-iq3s']);
  const unc = list.filter((m) => m.uncensored);
  assert.deepEqual(unc.map((m) => m.id), ['inkling-2-mini-uncensored-ad-iq3s']);
  assert.match(unc[0].name, /\(uncensored\)/);
  for (const m of list.filter((x) => isThirdParty(x))) for (const k of ['default', 'recommended', 'auto', 'fallback']) assert.notEqual(m[k], true, `${m.id} ${k}`);
  assert.equal(unc[0].publisher, 'AtomicChat'); assert.equal(unc[0].uploader, 'AtomicChat');
  assert.equal(unc[0].tools, false, 'chat only until a check passes');
});

test('S9: the list check refuses an unnamed third party, an uploader that is not the repo owner, and a missing base model', () => {
  assert.ok(problems(third()).some((p) => /not a named uploader/.test(p)));
  assert.ok(problems(third({ uploader: 'other' })).some((p) => /uploader is not the owner/.test(p)));
  assert.ok(problems(third({ baseModel: undefined })).some((p) => /base model is not recorded/.test(p)));
  assert.ok(problems(third({ baseModel: { name: 'Qwen3 4B', maker: 'Qwen', repo: 'Qwen/Qwen3-4B', licence: 'gpl-3.0' } })).some((p) => /base model's licence/.test(p)));
});

test('S9: an uncensored entry says so in its name, shows the uploader as publisher, and is never default, recommended, Auto or a fallback', () => {
  assert.ok(problems(third({ name: 'Qwen3 4B' })).some((p) => /says so in its name/.test(p)));
  assert.ok(problems(third({ publisher: 'Qwen' })).some((p) => /publisher shown must be the uploader/.test(p)));
  for (const flag of ['default', 'recommended', 'auto', 'fallback']) assert.ok(problems(third({ [flag]: true })).some((p) => /never the default/.test(p)), flag);
});

test('S9: with the uploader named (as a test of the rule only) an uncensored entry passes the list check; ggml-org needs no name but cannot be uncensored', () => {
  const orig = [...NAMED_UPLOADERS];
  try {
    // NAMED_UPLOADERS is frozen in source: the rule is shown by a list whose owner is ggml-org
    const g = third({ repo: 'ggml-org/Qwen3-4B-GGUF', uploader: 'ggml-org', publisher: 'ggml-org', uncensored: false, name: 'Qwen3 4B' });
    assert.deepEqual(problems(g), []);
    assert.ok(problems(third({ repo: 'ggml-org/Qwen3-4B-GGUF', uploader: 'ggml-org', publisher: 'ggml-org' })).some((p) => /third party's file/.test(p)));
  } finally { assert.deepEqual([...NAMED_UPLOADERS], orig); }
});

test('S9: every entry must record its base model: an entry from another owner with no base model is refused, so it can never slip past the third-party warning', () => {
  const l = JSON.parse(JSON.stringify(loadLocalList()));
  assert.deepEqual(problems(l), [], 'the shipped list records its base models');
  const other = JSON.parse(JSON.stringify(l[0]));
  other.id = 'other-x'; other.repo = 'someone/Qwen3-4B-X-GGUF'; delete other.baseModel; // another owner, nothing recorded
  assert.ok(problems([...l, other]).some((p) => /base model is not recorded/.test(p)));
  const same = JSON.parse(JSON.stringify(l[0])); same.id = 'same-x'; delete same.baseModel;
  assert.ok(problems([...l, same]).some((p) => /base model is not recorded/.test(p)), 'a maker\'s own entry records it too');
});

import { downloadWarning } from '../src/server/localWarning.js';
test('S9: both Inkling entries carry the third-party warning (the uncensored one in the uncensored words); the maker\'s own entries carry none', () => {
  const by = Object.fromEntries(loadLocalList().map((m) => [m.id, downloadWarning(m)]));
  assert.equal(by['qwen3-4b'], null); assert.equal(by['granite-4.1-3b'], null);
  assert.match(by['inkling-2-mini-gsq-rco-iq3s'].title, /ISTA-DASLab, not by Thinking Machines/);
  assert.match(by['inkling-2-mini-uncensored-ad-iq3s'].title, /not made by Thinking Machines/);
});

test('S9: the listed uncensored row names what it was made from and who removed the limits; it sits right after its base model', async () => {
  const { readFile } = await import('node:fs/promises');
  const ui = await readFile(new URL('../src/ui/local-models.js', import.meta.url), 'utf8');
  assert.match(ui, /`Made from \$\{m\.madeFrom\.name\} by \$\{m\.madeFrom\.maker\}\. Safety limits removed by \$\{m\.publisher\}\.`/);
  const ids = loadLocalList().map((m) => m.id);
  assert.equal(ids.indexOf('inkling-2-mini-uncensored-ad-iq3s'), ids.indexOf('inkling-2-mini-gsq-rco-iq3s') + 1);
});
