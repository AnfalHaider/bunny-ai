/** Piece B owns this file. P0 stubs: no checklist, no forced first tool, tasks and the finish check pass through. */
/** @returns {object[]} checklist items for this reply (built once) */
export function buildChecklist(ctx) { void ctx; return []; }
/** @returns {null | 'update_tasks'} the tool to force on round 0 (only where the provider supports tool_choice) */
export function firstToolChoice(ctx) { void ctx; return null; }
/** @returns {{ args: object } | { error: string }} */
export function taskUpdate(ctx, args) { void ctx; return { args }; }
/** @returns {{ nudge?: string, note?: string }} nudge: sent back to the model once; note: appended to the visible reply */
export function finishCheck(ctx) { void ctx; return {}; }
