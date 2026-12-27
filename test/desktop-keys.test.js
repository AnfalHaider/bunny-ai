import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopKeyAction, isDesktopApp } from '../src/ui/desktop-keys.js';
import { shortcutGroups } from '../src/ui/shortcuts.js';

const desktop = { bunnyDesktop: {} };
const browser = {};
const press = (key, extra = {}) => ({ key, ctrlKey: true, ...extra });

test('Ctrl+N, Ctrl+J and Ctrl+B act in the desktop app', () => {
  assert.equal(isDesktopApp(desktop), true);
  assert.equal(desktopKeyAction(press('n'), desktop), 'new-chat');
  assert.equal(desktopKeyAction(press('J'), desktop), 'workbench');
  assert.equal(desktopKeyAction(press('b'), desktop), 'sidebar');
  assert.equal(desktopKeyAction({ key: 'n', metaKey: true }, desktop), 'new-chat');
});

test('in a browser tab or on a phone they do nothing', () => {
  assert.equal(isDesktopApp(browser), false);
  for (const k of ['n', 'j', 'b']) assert.equal(desktopKeyAction(press(k), browser), null);
});

test('other combinations, held keys and bold in a text editor are left alone', () => {
  assert.equal(desktopKeyAction({ key: 'n' }, desktop), null);
  assert.equal(desktopKeyAction(press('n', { shiftKey: true }), desktop), null);
  assert.equal(desktopKeyAction(press('n', { altKey: true }), desktop), null);
  assert.equal(desktopKeyAction(press('n', { repeat: true }), desktop), null);
  assert.equal(desktopKeyAction(press('k'), desktop), null);
  assert.equal(desktopKeyAction(press('b', { target: { isContentEditable: true } }), desktop), null);
  assert.equal(desktopKeyAction(press('n', { target: { isContentEditable: true } }), desktop), 'new-chat');
});

test('the shortcuts list shows the three keys in the desktop app only', () => {
  const keys = (d) => shortcutGroups(false, d).flatMap((g) => g.items).map((i) => i.keys);
  assert.ok(['Ctrl+N', 'Ctrl+J', 'Ctrl+B'].every((k) => keys(true).includes(k)));
  assert.ok(['Ctrl+N', 'Ctrl+J', 'Ctrl+B'].every((k) => !keys(false).includes(k)));
});
