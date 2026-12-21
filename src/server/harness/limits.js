/**
 * Piece C owns this file (and ../writeLimit.js). P0: wraps fixes-0120's typed write limit (HIGH: Security's PASS before it merges; if it does not pass, `limitFor` returns null and the limit moves to piece C).
 * The enforcement itself is in workspace.js (insideEdit) through the rule limitFor returned; limitGate is the dispatcher's own check for other tools (a no-op for now).
 */
import { parseWriteRule } from '../writeLimit.js'; // kept for piece C: its parser and refusal text, NOT in force in P0 (see below)
void parseWriteRule;
export const WRITE_LIMIT_IN_FORCE = false; // Security FAIL at cde7a4af (docs/security/2026-12-22-write-limit-0120-review.md on claude/security-signoff-write-limit-cde7a4af): F1 the path is matched as spelled (NTFS aliases, junctions), F2 schedule/device messages count as typed. Piece C fixes both and turns this on.

/** @returns {null | object} the rule for this chat, from the person's own typed words */
export function limitFor(ctx) { return WRITE_LIMIT_IN_FORCE ? parseWriteRule(ctx.typed) : null; }
/** @returns {null | { error: string }} */
export function limitGate(ctx, name, args) { void ctx; void name; void args; return null; }
/** @returns {object[]} extra tool definitions (the Lift tool, later) */
export function limitToolDefinitions(ctx) { void ctx; return []; }
