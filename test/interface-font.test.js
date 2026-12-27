// Fonts after the redesign: a missing or empty interface font gets the new default (the stylesheet's), a saved choice stays exactly as chosen
// (including 'system'), a chosen font covers the headings too, and the code font is the bundled one unless one was saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const style = new Map();
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), location: { search: '', pathname: '/', href: 'http://127.0.0.1/' } };
globalThis.document = {
  head: null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
  documentElement: { dataset: {}, style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k) } },
};
globalThis.localStorage = { setItem() {}, removeItem() {}, getItem: () => null };
const { applyAppearance } = await import('../src/ui/api.js');

const run = (settings) => { style.clear(); applyAppearance(settings); return Object.fromEntries(style); };

test('absent and empty interface font: nothing is set, so the stylesheet default (Source Sans 3, Nunito headings) applies', () => {
  for (const s of [{}, { interfaceFont: '' }, { interfaceFont: 'bunny' }]) {
    const v = run(s);
    assert.equal(v['--font-sans'], undefined);
    assert.equal(v['--font-head'], undefined);
  }
});

test("'system' stays the old stack, for the text and the headings", () => {
  const v = run({ interfaceFont: 'system' });
  assert.match(v['--font-sans'], /^"Inter", ui-sans-serif/);
  assert.equal(v['--font-head'], v['--font-sans']);
});

test('a named font is kept, and also covers the headings', () => {
  const v = run({ interfaceFont: 'lexend' });
  assert.match(v['--font-sans'], /Bunny Lexend/);
  assert.equal(v['--font-head'], v['--font-sans']);
});

test('response font follows the interface unless one is chosen; code font is the bundled one unless one is saved', async () => {
  assert.equal(run({})['--font-reply'], undefined);
  assert.equal(run({ responseFont: 'match' })['--font-reply'], undefined);
  assert.match(run({ responseFont: 'serif' })['--font-reply'], /Georgia/);
  assert.equal(run({})['--font-mono'], undefined);
  assert.match(run({ codeFont: 'Cascadia Code' })['--font-mono'], /^"Cascadia Code"/);
  const css = await readFile(new URL('../docs/design/bunny-design-system.css', import.meta.url), 'utf8');
  assert.match(css, /--font-mono:\s*"Bunny JetBrains Mono"/);
});
