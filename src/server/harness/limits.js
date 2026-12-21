/**
 * Piece C owns this file (and ../writeLimit.js). P0: wraps fixes-0120's typed write limit (HIGH: Security's PASS before it merges; if it does not pass, `limitFor` returns null and the limit moves to piece C).
 * The enforcement itself is in workspace.js (insideEdit) through the rule limitFor returned; limitGate is the dispatcher's own check for other tools (a no-op for now).
 */
import { parseWriteRule } from '../writeLimit.js';

/** @returns {null | object} the rule for this chat, from the person's own typed words */
export function limitFor(ctx) { return parseWriteRule(ctx.typed); }
/** @returns {null | { error: string }} */
export function limitGate(ctx, name, args) { void ctx; void name; void args; return null; }
/** @returns {object[]} extra tool definitions (the Lift tool, later) */
export function limitToolDefinitions(ctx) { void ctx; return []; }
