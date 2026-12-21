/** Piece D owns this file. P0 stubs: no opinion, so the permission path decides as before. */
/** @returns {null | 'allow' | 'ask' | 'judge'} null = no opinion */
export function decide(ctx, name, args) { void ctx; void name; void args; return null; }
/** Called when an Allow click resolves. scope: 'once' | 'chat' | 'always'. */
export function recordAllow(ctx, name, args, scope) { void ctx; void name; void args; void scope; }
/** @returns {null | string} a model id for the check, on the chat's own provider (null = the usual choice) */
export function judgeModel(ctx) { void ctx; return null; }
/** What the person allowed with a click in this chat, for the judge to read: [{ scope, summary }]. */
export function approvalsFor(ctx) { void ctx; return []; }
/** A chat's Allows are forgotten (it was deleted, or Plan mode was turned on). */
export function forgetChat(chatId) { void chatId; }
