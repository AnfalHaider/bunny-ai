/**
 * SP-7 (Security, 2026-12-29): the one warning shown when Download is pressed for a file that was not made by the model's maker. The words are Security's; a change of words goes back to them.
 *  - third party and uncensored: "This file was not made by {maker}."  with three bullets;
 *  - third party, a normal model: "This file was prepared by {uploader}, not by {maker}."  with two bullets;
 *  - the maker's own file, or ggml-org's: no warning.
 */
import { GGML_ORG, isThirdParty, repoOwner } from '../providers/localList.js';

const GB = 1024 ** 3;
const size = (n) => `${(n / GB).toFixed(1)} GB`;

export function downloadWarning(entry) {
  if (!entry || !isThirdParty(entry) || repoOwner(entry) === GGML_ORG) return null;
  const maker = String(entry.baseModel.maker);
  const uploader = String(entry.uploader ?? entry.publisher);
  const uncensored = entry.uncensored === true;
  const inside = 'Bunny cannot see inside the file. A harmful one could take over the program that runs it, which can read your files and use the internet. Only download from people you trust.';
  const bullets = uncensored
    ? [`Changed by ${uploader}. Its maker's safety limits are gone: it may give harmful or false answers.`,
      'With tools on it can act on your files when you ask, or when a page or a file tells it to. Your permission mode applies.', inside]
    : [`Prepared by ${uploader}.`, inside];
  return {
    title: uncensored ? `This file was not made by ${maker}.` : `This file was prepared by ${uploader}, not by ${maker}.`,
    bullets,
    line: `${entry.file} · ${size(entry.size)} · huggingface.co`,
  };
}
