/** LOCAL-MODELS LM-5c and Security's SP-7: the curated list, frozen in source, and the checks every entry must pass. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function loadLocalList(file = fileURLToPath(new URL('./localModels.json', import.meta.url))) {
  return JSON.parse(readFileSync(file, 'utf8')).models;
}

/**
 * SP-7 (Security, 2026-12-29): who may publish a listed file: the model's maker, ggml-org (llama.cpp's own organisation), or a named third party, one entry at a time.
 * A name is added here only after Security has reviewed the entry that needs it. Lower case; the repository's owner on the host.
 */
export const GGML_ORG = 'ggml-org';
export const NAMED_UPLOADERS = Object.freeze(['ista-daslab', 'atomicchat']); // Inkling 2 Mini: the normal file and the uncensored one (entries pending Security's review and QA's runs)

export const repoOwner = (m) => String(m?.repo ?? '').split('/')[0].toLowerCase();
/** A file that someone other than the model's maker prepared (ggml-org's own files count as a third party's here only for the wording; they carry no warning). */
export const isThirdParty = (m) => Boolean(m?.baseModel?.repo) && repoOwner(m) !== String(m.baseModel.repo).split('/')[0].toLowerCase();

/** Problems with a list (empty = fine). Used by the gate and the tests. */
export function checkLocalList(list, { sourcesText = null, forSigning = false } = {}) {
  const problems = [];
  if (!Array.isArray(list) || !list.length) return ['no models are listed'];
  const ids = new Set();
  for (const m of list) {
    const say = (t) => problems.push(`${m?.id ?? '?'}: ${t}`);
    if (!/^[a-z0-9][a-z0-9.-]{1,40}$/.test(String(m.id))) say('bad id');
    if (ids.has(m.id)) say('listed twice'); ids.add(m.id);
    if (!['apache-2.0', 'mit'].includes(m.licence)) say(`licence ${m.licence} is not apache-2.0 or mit`);
    if (m.gated !== false) say('gated is not false');
    // optional measured figures (frozen list only): a number in a sane range, or absent
    for (const [k, lo, hi] of [['commitFixedBytes', 2 * 1024 ** 3, 32 * 1024 ** 3], ['cardNeedBytes', 0, 64 * 1024 ** 3]]) if (m[k] !== undefined && !(typeof m[k] === 'number' && Number.isFinite(m[k]) && m[k] >= lo && m[k] <= hi)) say(`${k} is not a number between ${lo} and ${hi}`);
    if (!/^[0-9a-f]{40}$/.test(String(m.revision))) say('revision is not a 40-hex commit');
    if (!/^[0-9a-f]{64}$/.test(String(m.sha256))) say('no sha256');
    if (!(Number(m.size) > 0)) say('no size');
    if (!/^[A-Za-z0-9._-]{1,128}\.gguf$/.test(String(m.file))) say('the file is not a plain .gguf name');
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(String(m.repo))) say('the repo is not owner/name');
    if (!m.publisher || !m.name) say('no name or publisher');
    if (!(Number(m.kvBytesPerToken) > 0) || !(Number(m.nativeCtx) > 0)) say('no cache size per token or native context (read from the model, never guessed)');
    if (m.tools === true && !/S-LM2/.test(String(m.toolsProof ?? ''))) say('tools is true without a recorded S-LM2 result');
    if (sourcesText !== null && !(String(sourcesText).includes(m.sha256) && String(sourcesText).includes(m.revision))) say('is not in localModels.sources.md');
    // SP-7 2026-12-29: files that are uncensored, or prepared by someone other than the maker
    const uncensored = m.uncensored === true; const third = isThirdParty(m);
    // Security 2026-12-29: every entry records its base model, so that "made by someone else" is always judged from the record and never skipped
    const b = m.baseModel;
    if (!b || !b.name || !b.maker || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(String(b.repo ?? ''))) say('its base model is not recorded (name, maker, repo)');
    if (uncensored || third || m.uploader) {
      if (b && b.name && b.maker && b.repo && !['apache-2.0', 'mit'].includes(b.licence)) say(`the base model's licence ${b.licence} is not apache-2.0 or mit`);
      if (third && repoOwner(m) !== GGML_ORG) {
        if (!NAMED_UPLOADERS.includes(repoOwner(m))) say(`${repoOwner(m)} is not a named uploader (a new one needs Security's review)`);
        if (String(m.uploader ?? '').toLowerCase() !== repoOwner(m)) say('the uploader is not the owner of the repo');
        if (m.publisher !== m.uploader) say('the publisher shown must be the uploader');
      }
      if (uncensored && !/\(uncensored\)/i.test(String(m.name))) say('an uncensored entry says so in its name');
      if (uncensored && repoOwner(m) === GGML_ORG) say('an uncensored entry is a third party\'s file');
      if ((uncensored || third) && (m.default === true || m.recommended === true || m.auto === true || m.fallback === true)) say('it is never the default, never recommended, never chosen by Auto or as a fallback');
    }
    if (m.template?.status === 'read' && !/^[0-9a-f]{64}$/.test(String(m.template.sha256))) say('its chat template is marked read but has no sha256');
    if (sourcesText !== null && m.template?.status === 'read' && !String(sourcesText).includes(m.template.sha256)) say('its chat template sha256 is not in localModels.sources.md');
    if (forSigning && m.template?.status !== 'read') say('its chat template has not been read (PENDING in localModels.sources.md)');
  }
  return problems;
}
