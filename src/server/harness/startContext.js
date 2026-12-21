/** Piece A owns this file. P0 stub: what fixes-0120 put in the instructions of a folder chat (the folder's top level, the folder-first and questions rules, the notes kept for the folder). */
import { folderListing, folderNotes, FOLDER_FIRST_RULE, QUESTIONS_RULE } from '../folderLook.js';

/** @param {object} ctx the reply's context (see index.js) @returns {Promise<string>} text added after "Workspace folder: ..." ('' when there is no folder) */
export async function startContext(ctx) {
  if (!ctx.root) return '';
  const listing = await folderListing(ctx.root);
  const note = await folderNotes(ctx.root);
  return (listing ? ` What is in the folder (top level): ${listing}. ` : ' ') + FOLDER_FIRST_RULE + ' ' + QUESTIONS_RULE + (note ? `\n${note}` : '');
}
