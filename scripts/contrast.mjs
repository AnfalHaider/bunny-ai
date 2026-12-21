// UX-AUDIT 7: measure the contrast (WCAG 2.x) of the state colours that are used as small text, in both themes, against the grounds they sit on.
// Prints a table and exits 1 when a pair is under 4.5:1. `node scripts/contrast.mjs`
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../docs/design/bunny-design-system.css', import.meta.url), 'utf8');
/** The tokens of the :root block (light) and the [data-theme="dark"] block, read from the file itself, so the check cannot drift from the design system. */
function tokens(block) { const out = {}; for (const m of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim(); return out; }
const lightBlock = css.slice(css.indexOf(':root'), css.indexOf('[data-theme="dark"]'));
const darkBlock = css.slice(css.indexOf('[data-theme="dark"]'), css.indexOf('@media (prefers-color-scheme: dark)'));
const light = tokens(lightBlock); const dark = { ...light, ...tokens(darkBlock) };

const rgb = (v) => { // #rgb, #rrggbb or rgba(r,g,b,a)
  let m = /^#([0-9a-f]{6})$/i.exec(v); if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = /^rgba?\(([^)]+)\)$/.exec(v); if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  throw new Error(`cannot read colour ${v}`);
};
const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1); };
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (fg, pct, under) => over([...rgb(fg).slice(0, 3), pct / 100], under); // color-mix(in srgb, fg pct%, transparent) over `under`

const rows = [];
for (const [theme, t] of [['light', light], ['dark', dark]]) {
  const bg = rgb(t.bg); const side = rgb(t['bg-sidebar']); const surface = rgb(t.surface);
  for (const [ground, g] of [['canvas', bg], ['sidebar', side], ['surface', surface]]) {
    rows.push([theme, `--bad-text on ${ground}`, ratio(rgb(t['bad-text']), g)]);
    rows.push([theme, `--warn-text on ${ground}`, ratio(rgb(t['warn-text']), g)]);
    rows.push([theme, `--ok-text on ${ground}`, ratio(rgb(t['ok-text']), g)]);
  }
  rows.push([theme, 'destructive button (--on-bad on --bad-text)', ratio(rgb(t['on-bad']), rgb(t['bad-text']))]);
  // the sidebar status tags: text on its own tint over the sidebar
  rows.push([theme, 'tag "needs you" (--warn-text on 20% --warn)', ratio(rgb(t['warn-text']), mix(t.warn, 20, side))]);
  rows.push([theme, 'tag "ready" (--ok-text on 16% --ok)', ratio(rgb(t['ok-text']), mix(t.ok, 16, side))]);
  rows.push([theme, 'tag "failed" (--bad-text on 10-12% --bad)', ratio(rgb(t['bad-text']), mix(t.bad, 12, side))]);
}
let bad = 0;
for (const [theme, what, r] of rows) { const ok = r >= 4.5; if (!ok) bad += 1; console.log(`${ok ? 'ok  ' : 'LOW '} ${theme.padEnd(5)} ${r.toFixed(2).padStart(5)}:1  ${what}`); }
console.log(bad ? `${bad} pair(s) under 4.5:1` : 'every pair is 4.5:1 or better');
process.exit(bad ? 1 : 0);
