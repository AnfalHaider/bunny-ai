/**
 * Piece A (v0.1.20): the starting context of a folder chat. One block (at most 2,000 characters): the folder's names to depth 2 with project roots marked, the file count, the git branch and how many
 * files changed, and the names of the rules and brief files, then the fixed rule "read the files above that bear on the request first". The folder's own rules file still reaches the model only
 * through the existing folder-rules path (trusted folders only, frozen by hash); nothing here adds a trust path, and a name listed here is only a name.
 */
import { folderOverview, folderNotes, FOLDER_FIRST_RULE, QUESTIONS_RULE } from '../folderLook.js';
import { gitBranch, gitChangedCount } from '../workspace.js';

/** @param {object} ctx the reply's context (see index.js) @returns {Promise<string>} text added after "Workspace folder: ..." ('' when there is no folder) */
export async function startContext(ctx) {
  if (!ctx.root) return '';
  const [branch, changed] = await Promise.all([gitBranch(ctx.root).catch(() => null), gitChangedCount(ctx.root).catch(() => null)]);
  const overview = await folderOverview(ctx.root, { git: branch ? { branch, changed } : null });
  const note = await folderNotes(ctx.root);
  return `\n${overview}\n${FOLDER_FIRST_RULE} ${QUESTIONS_RULE}${note ? `\n${note}` : ''}`;
}
