import assert from 'node:assert/strict';
import test from 'node:test';

import { installMediaPermission, permissionAllowed } from '../electron/media-permission.js';

// VOICE-INPUT: the one permission Bunny's windows get is the microphone, for Bunny's own pages in a Bunny window. Everything else on the shared default session is refused.
const ORIGIN = 'http://127.0.0.1:41234';
const APP = `${ORIGIN}/src/ui/index.html`;
const ask = (over = {}) => ({ permission: 'media', mediaTypes: ['audio'], url: APP, origin: ORIGIN, inBunnyWindow: true, ...over });

test('the main window may use the microphone, and only audio', () => {
  assert.equal(permissionAllowed(ask()), true);
  assert.equal(permissionAllowed(ask({ url: `${ORIGIN}/src/ui/settings.html?embed=1` })), true, 'Settings runs inside the app page');
  assert.equal(permissionAllowed(ask({ mediaTypes: undefined, mediaType: 'audio' })), true, 'the check form');
});

test('video, audio with video, an unknown media type, and every other permission are refused', () => {
  assert.equal(permissionAllowed(ask({ mediaTypes: ['video'] })), false);
  assert.equal(permissionAllowed(ask({ mediaTypes: ['audio', 'video'] })), false);
  assert.equal(permissionAllowed(ask({ mediaTypes: [] })), false);
  assert.equal(permissionAllowed(ask({ mediaTypes: undefined, mediaType: 'video' })), false);
  assert.equal(permissionAllowed(ask({ mediaTypes: undefined, mediaType: 'unknown' })), false);
  for (const permission of ['geolocation', 'display-capture', 'clipboard-read', 'clipboard-write', 'midi', 'openExternal', 'mediaKeySystem', 'pointerLock']) assert.equal(permissionAllowed(ask({ permission })), false, permission);
});

test('the Quick ask bar (a file page), an artifact page, another site and web contents that are not a Bunny window are refused', () => {
  assert.equal(permissionAllowed(ask({ url: 'file:///C:/Program%20Files/Bunny/resources/app/electron/quick-ask/bar.html' })), false, 'the bar');
  assert.equal(permissionAllowed(ask({ url: `${ORIGIN}/api/artifacts/abc/raw` })), false, 'a model-written artifact');
  assert.equal(permissionAllowed(ask({ url: 'https://example.com/' })), false, 'another site');
  assert.equal(permissionAllowed(ask({ url: `http://127.0.0.1:9999/src/ui/index.html` })), false, 'another port');
  assert.equal(permissionAllowed(ask({ inBunnyWindow: false })), false, 'a panel view');
});

test('the handlers on a session: request and check agree, and a window that is a bar or panel gets false', async () => {
  let request; let check;
  const ses = { setPermissionRequestHandler: (f) => { request = f; }, setPermissionCheckHandler: (f) => { check = f; } };
  const main = { getURL: () => APP };
  const bar = { getURL: () => 'file:///x/quick-ask/bar.html' };
  const panel = { getURL: () => 'https://example.com/' };
  installMediaPermission(ses, { getOrigin: () => ORIGIN, windowOf: (c) => (c === panel ? null : c) });
  const answer = (c, permission, details) => new Promise((r) => request(c, permission, r, details));
  assert.equal(await answer(main, 'media', { mediaTypes: ['audio'], requestingUrl: APP }), true);
  assert.equal(await answer(main, 'media', { mediaTypes: ['video'], requestingUrl: APP }), false);
  assert.equal(await answer(bar, 'media', { mediaTypes: ['audio'], requestingUrl: bar.getURL() }), false);
  assert.equal(await answer(panel, 'media', { mediaTypes: ['audio'], requestingUrl: APP }), false);
  assert.equal(await answer(main, 'geolocation', { requestingUrl: APP }), false);
  assert.equal(check(main, 'media', ORIGIN, { mediaType: 'audio', requestingUrl: APP }), true);
  assert.equal(check(main, 'media', ORIGIN, { mediaType: 'video', requestingUrl: APP }), false);
  assert.equal(check(panel, 'media', ORIGIN, { mediaType: 'audio', requestingUrl: APP }), false);
  assert.equal(check(null, 'media', ORIGIN, { mediaType: 'audio', requestingUrl: APP }), false);
});

test('notifications, fullscreen and clipboard-sanitized-write: allowed for the main window, refused for an artifact page, the bar and a panel view, in both handlers', async () => {
  for (const permission of ['notifications', 'fullscreen', 'clipboard-sanitized-write']) {
    assert.equal(permissionAllowed(ask({ permission, mediaTypes: undefined })), true, `${permission}: main window`);
    assert.equal(permissionAllowed(ask({ permission, mediaTypes: undefined, url: `${ORIGIN}/api/artifacts/abc/raw` })), false, `${permission}: artifact`);
    assert.equal(permissionAllowed(ask({ permission, mediaTypes: undefined, url: 'file:///x/quick-ask/bar.html' })), false, `${permission}: bar`);
    assert.equal(permissionAllowed(ask({ permission, mediaTypes: undefined, inBunnyWindow: false })), false, `${permission}: panel view`);
  }
  let request; let check;
  installMediaPermission({ setPermissionRequestHandler: (f) => { request = f; }, setPermissionCheckHandler: (f) => { check = f; } }, { getOrigin: () => ORIGIN, windowOf: (c) => (c.panel ? null : c) });
  const main = { getURL: () => APP }; const panel = { panel: true, getURL: () => APP };
  for (const permission of ['notifications', 'fullscreen', 'clipboard-sanitized-write']) {
    assert.equal(await new Promise((r) => request(main, permission, r, { requestingUrl: APP })), true);
    assert.equal(await new Promise((r) => request(panel, permission, r, { requestingUrl: APP })), false);
    assert.equal(check(main, permission, ORIGIN, { requestingUrl: APP }), true);
    assert.equal(check(panel, permission, ORIGIN, { requestingUrl: APP }), false);
    assert.equal(check(main, permission, ORIGIN, { requestingUrl: `${ORIGIN}/api/artifacts/abc/raw` }), false);
  }
});
