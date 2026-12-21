/** Piece G owns this file. P0 stub: no decision for the scope (the "Where should Bunny keep this note?" card runs), and the folder's notes load here, once, behind the memory gates. */
import { folderNotes } from '../folderLook.js';

/** @returns {null | 'folder' | 'project' | 'global'} (second argument: the remember call's arguments) */
export function scopeFor(ctx, args) { void ctx; void args; return null; }
/** @returns {Promise<string>} scoped memory as text for the instructions: '' when memory is off, the chat is private, or the request is from a device */
export async function loadScoped(ctx) {
  if (!ctx?.root || ctx.incognito || ctx.remote || ctx.device || ctx.settings?.memoryEnabled === false) return '';
  return folderNotes(ctx.root);
}
