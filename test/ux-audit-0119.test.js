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
