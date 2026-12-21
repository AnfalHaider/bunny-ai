export const DEFAULTS = { theme: 'light', showBadge: true };
export function load(raw) { try { return { ...DEFAULTS, ...JSON.parse(raw) }; } catch { return { ...DEFAULTS }; } }
export function save(s) { return JSON.stringify(s); }
