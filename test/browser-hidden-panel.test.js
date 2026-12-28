// A panel that is not showing gives an empty capture: that is said in words, never handed on as a picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { controlView } from '../electron/browserAgent.js';

const image = (width, height) => ({ getSize: () => ({ width, height }), isEmpty: () => !width || !height, resize: () => image(1280, 800), toDataURL: () => (width ? 'data:image/png;base64,AAAA' : 'data:image/png;base64,') });
const contents = (picture) => ({ capturePage: async () => picture, getURL: () => 'http://127.0.0.1/', executeJavaScript: async () => ({}), executeJavaScriptInIsolatedWorld: async () => ({}) });

test('an empty capture is an error in plain words, with no picture and no "taken"', async () => {
  const out = await controlView(contents(image(0, 0)), 'bunny-tab-1', 'screenshot', {});
  assert.match(out.error, /panel is not showing/);
  assert.equal(out.image, undefined);
  assert.equal(out.note, undefined);
});

test('a capture with a size is a picture as before', async () => {
  const out = await controlView(contents(image(800, 600)), 'bunny-tab-1', 'screenshot', {});
  assert.equal(out.image, 'data:image/png;base64,AAAA');
});
