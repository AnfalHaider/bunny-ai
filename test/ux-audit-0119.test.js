// UX-AUDIT 0.1.19: the contrast of the state colours (item 7) and the shortcuts list (item 11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { shortcutGroups } from '../src/ui/shortcuts.js';

test('7: every state colour used as small text is 4.5:1 or better in both themes (scripts/contrast.mjs)', () => {
  const out = execFileSync(process.execPath, ['scripts/contrast.mjs'], { encoding: 'utf8' });
  assert.match(out, /every pair is 4\.5:1 or better/);
});

test('7: --danger is gone: the project Delete link and the sidebar tags use the theme tokens', () => {
  const css = readFileSync(new URL('../docs/design/bunny-app-bindings.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /var\(--danger/);
  assert.doesNotMatch(css, /#9a6b00|color: #1f8a5b; background: color-mix/);
  assert.match(css, /\.status-tag\.is-needs-you \{ color: var\(--warn-text\)/);
  assert.match(css, /\.status-tag\.is-ready \{ color: var\(--ok-text\)/);
});

test('11: the shortcuts list names the keys the page binds, with Ctrl on Windows and the command key on a Mac', () => {
  const win = shortcutGroups(false).flatMap((g) => g.items).map((i) => i.keys);
  assert.ok(win.includes('Ctrl+K') && win.includes('Ctrl+/') && win.includes('Ctrl+,') && win.includes('Ctrl+Enter'));
  const mac = shortcutGroups(true).flatMap((g) => g.items).map((i) => i.keys);
  assert.ok(mac.includes('⌘+K') && mac.includes('⌘+/'));
  const chat = readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8');
  assert.match(chat, /e\.key === '\/'\) \{ e\.preventDefault\(\); openShortcuts/);
  assert.match(chat, /e\.key === 'k' \|\| e\.key === 'K'/);
});

test('1: no page asks with the system confirm or prompt box any more; the one dialog (askConfirm) is used instead', () => {
  for (const f of ['chat.js', 'automation.html', 'customize.html', 'providers.html', 'settings.html']) {
    const src = readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /(?<![\w.])(?:window\.)?(?:confirm|prompt)\(/, `${f} still uses a system box`);
    assert.match(src, /askConfirm/, `${f} uses askConfirm`);
  }
});

test('9: the first-run example prompts are one list, and the first-run setting is a known setting key', async () => {
  const { EXAMPLE_PROMPTS } = await import('../src/ui/first-run.js');
  assert.equal(EXAMPLE_PROMPTS.length, 3);
  const { ORDINARY_SETTING_KEYS } = await import('../src/server/settingKeys.js');
  assert.ok(ORDINARY_SETTING_KEYS.includes('firstRunDone'));
});
