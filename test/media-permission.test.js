import assert from 'node:assert/strict';
import test from 'node:test';

import { installMediaPermission, mediaAllowed } from '../electron/media-permission.js';

// VOICE-INPUT: the one permission Bunny's windows get is the microphone, for Bunny's own pages in a Bunny window. Everything else on the shared default session is refused.
const ORIGIN = 'http://127.0.0.1:41234';
const APP = `${ORIGIN}/src/ui/index.html`;
const ask = (over = {}) => ({ permission: 'media', mediaTypes: ['audio'], url: APP, origin: ORIGIN, inBunnyWindow: true, ...over });

test('the main window may use the microphone, and only audio', () => {
  assert.equal(mediaAllowed(ask()), true);
  assert.equal(mediaAllowed(ask({ url: `${ORIGIN}/src/ui/settings.html?embed=1` })), true, 'Settings runs inside the app page');
  assert.equal(mediaAllowed(ask({ mediaTypes: undefined, mediaType: 'audio' })), true, 'the check form');
});

test('video, audio with video, an unknown media type, and every other permission are refused', () => {
  assert.equal(mediaAllowed(ask({ mediaTypes: ['video'] })), false);
  assert.equal(mediaAllowed(ask({ mediaTypes: ['audio', 'video'] })), false);
  assert.equal(mediaAllowed(ask({ mediaTypes: [] })), false);
  assert.equal(mediaAllowed(ask({ mediaTypes: undefined, mediaType: 'video' })), false);
  assert.equal(mediaAllowed(ask({ mediaTypes: undefined, mediaType: 'unknown' })), false);
  for (const permission of ['geolocation', 'notifications', 'display-capture', 'clipboard-read', 'midi', 'openExternal', 'fullscreen', 'mediaKeySystem']) assert.equal(mediaAllowed(ask({ permission })), false, permission);
});

test('the Quick ask bar (a file page), an artifact page, another site and web contents that are not a Bunny window are refused', () => {
  assert.equal(mediaAllowed(ask({ url: 'file:///C:/Program%20Files/Bunny/resources/app/electron/quick-ask/bar.html' })), false, 'the bar');
  assert.equal(mediaAllowed(ask({ url: `${ORIGIN}/api/artifacts/abc/raw` })), false, 'a model-written artifact');
  assert.equal(mediaAllowed(ask({ url: 'https://example.com/' })), false, 'another site');
  assert.equal(mediaAllowed(ask({ url: `http://127.0.0.1:9999/src/ui/index.html` })), false, 'another port');
  assert.equal(mediaAllowed(ask({ inBunnyWindow: false })), false, 'a panel view');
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
  assert.equal(await answer(main, 'notifications', { requestingUrl: APP }), false);
  assert.equal(check(main, 'media', ORIGIN, { mediaType: 'audio', requestingUrl: APP }), true);
  assert.equal(check(main, 'media', ORIGIN, { mediaType: 'video', requestingUrl: APP }), false);
  assert.equal(check(panel, 'media', ORIGIN, { mediaType: 'audio', requestingUrl: APP }), false);
  assert.equal(check(null, 'media', ORIGIN, { mediaType: 'audio', requestingUrl: APP }), false);
});
