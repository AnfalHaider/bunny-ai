import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createChooserGate } from '../electron/chooser-gate.js';

// Hardening after Security's review of Attach: window-only (N2) and one chooser open per window (N1).
const own = (id = 1) => ({ sender: { id }, senderFrame: { url: 'app://bunny/index.html' } });
const stranger = { sender: { id: 1 }, senderFrame: { url: 'https://elsewhere.test/' } };
const gate = () => createChooserGate({ allowedSender: (e) => e.senderFrame.url.startsWith('app://bunny/') });

test('N2: a page that is not Bunny\'s own gets "Not allowed" and the chooser never opens', async () => {
  let opened = 0;
  const handler = gate().guard(async () => { opened += 1; return '/some/folder'; }, null);
  assert.deepEqual(await handler(stranger), { ok: false, message: 'Not allowed' });
  assert.equal(opened, 0);
  assert.equal(await handler(own()), '/some/folder');
});

test('N1: a second request from the same window while a chooser is open is refused; another window, or the same one after it closes, is fine; a throw frees the window', async () => {
  let release; const held = new Promise((r) => { release = r; });
  let calls = 0;
  const g = gate();
  const files = g.guard(async () => { calls += 1; await held; return { ok: true }; }, { ok: false, message: 'A file chooser is already open.' });
  const first = files(own(1));
  assert.deepEqual(await files(own(1)), { ok: false, message: 'A file chooser is already open.' });
  const other = files(own(2)); // another window has its own
  release();
  assert.deepEqual(await Promise.all([first, other]), [{ ok: true }, { ok: true }]);
  assert.equal(calls, 2);
  assert.deepEqual(await files(own(1)), { ok: true }, 'after it closes, the window may ask again');
  const boom = g.guard(async () => { throw new Error('dialog failed'); }, null);
  await assert.rejects(() => boom(own(3)));
  const after = g.guard(async () => 'ok', null);
  assert.equal(await after(own(3)), 'ok', 'a failed chooser does not leave the window locked');
  const folder = g.guard(async () => { await held; return '/f'; }, null);
  const a = folder(own(4)); assert.equal(await folder(own(4)), null, 'the folder chooser answers a second request as a cancel'); await a;
});

test('main.js: Attach and Choose a folder are both behind the gate', () => {
  const main = readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8');
  assert.match(main, /ipcMain\.handle\('dialog:pickFiles', chooserGate\.guard\(/);
  assert.match(main, /ipcMain\.handle\('dialog:pickFolder', chooserGate\.guard\(/);
});
