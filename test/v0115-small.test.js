import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v0.1.15 small items (Builder B).
const chat = readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8');

test('the command palette is redrawn when the chat list loads late', () => {
  const load = chat.slice(chat.indexOf('async function loadSessions()'), chat.indexOf('/**\n * Background chats'));
  assert.match(load, /state\.sessions = rows;[\s\S]*refreshPalette\(\)/);
  const fn = chat.slice(chat.indexOf('function refreshPalette()'), chat.indexOf('function closePalette()'));
  assert.match(fn, /backdrop\.hidden/, 'nothing happens while the palette is closed');
  assert.match(fn, /renderPalette\(input\.value\)/, 'it redraws from the typed query');
});
