// Pasting and dropping into the message box: what is taken, and what a picture must be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sniffPicture, pastedPictures, takeIn, MAX_PICTURE_PIXELS } from '../src/ui/paste-files.js';

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = (w, h) => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, ...u32(w), ...u32(h), 8, 6, 0, 0, 0]);
const gif = (w, h) => new Uint8Array([71, 73, 70, 56, 57, 97, w & 255, w >> 8, h & 255, h >> 8, 0, 0, 0]);
const jpeg = (w, h) => new Uint8Array([255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 17, 0, 255, 217]);
const webp = (w, h) => new Uint8Array([82, 73, 70, 70, 22, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88, 10, 0, 0, 0, 0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, 0, (h - 1) & 255, ((h - 1) >> 8) & 255, 0]);
const file = (bytes, name, type) => new File([bytes], name, { type });
const item = (f) => ({ kind: 'file', type: f.type, getAsFile: () => f });

test('a picture is known by its bytes, with its size from the header', () => {
  for (const [bytes, type, ext] of [[png(30, 20), 'image/png', 'png'], [gif(30, 20), 'image/gif', 'gif'], [jpeg(30, 20), 'image/jpeg', 'jpg'], [webp(30, 20), 'image/webp', 'webp']]) assert.deepEqual(sniffPicture(bytes), { type, ext, width: 30, height: 20 });
  for (const bytes of [new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), new TextEncoder().encode('MZ not a picture'), png(0, 4).slice(0, 12)]) assert.equal(sniffPicture(bytes), null);
});

test('paste rule: with any text on the clipboard the text is pasted; pictures are taken only when there is no text; only picture items are taken', () => {
  const pic = file(png(2, 2), 'image.png', 'image/png');
  const doc = file('hello', 'a.txt', 'text/plain');
  assert.deepEqual(pastedPictures({ text: 'cells from a sheet', items: [item(pic)] }), []);
  assert.deepEqual(pastedPictures({ text: '', items: [{ kind: 'string', type: 'text/html' }, item(pic)] }), [pic]); // a picture copied from a web page: its HTML is not read
  assert.deepEqual(pastedPictures({ text: '', items: [item(doc)] }), []);
});

test('a pasted picture is named by Bunny from what it is; what is not one is refused with a plain line', async () => {
  const now = new Date(2026, 11, 31, 9, 5);
  const got = await takeIn([file(png(2, 2), 'C:\\secret\\name.jpg', 'image/jpeg'), file(jpeg(2, 2), 'x', 'image/png')], { pasted: true, now, held: 0 });
  assert.deepEqual(got.files.map((f) => [f.name, f.type]), [['Pasted picture 2026-12-31 09.05.png', 'image/png'], ['Pasted picture 2026-12-31 09.05 (2).jpg', 'image/jpeg']]);
  const bad = await takeIn([file('not a picture', 'a.png', 'image/png')], { pasted: true, now, held: 0 });
  assert.deepEqual(bad.files, []);
  assert.match(bad.problems[0], /not a PNG, JPEG, WebP or GIF picture/);
});

test('a picture too large in pixels is refused from its header; a message holds eight files', async () => {
  const side = Math.ceil(Math.sqrt(MAX_PICTURE_PIXELS)) + 1;
  const huge = await takeIn([file(png(side, side), 'a.png', 'image/png')], { pasted: true, held: 0 });
  assert.deepEqual(huge.files, []);
  assert.match(huge.problems[0], /too large/);
  const many = await takeIn([file(png(2, 2), 'a.png', 'image/png'), file(png(2, 2), 'b.png', 'image/png')], { pasted: true, held: 7 });
  assert.equal(many.files.length, 1);
  assert.match(many.problems[0], /8 files/);
});

test('a dropped file that is not a picture goes through as it is; a dropped picture keeps its own name', async () => {
  const doc = file('hello', 'notes.txt', 'text/plain');
  const got = await takeIn([doc, file(png(2, 2), 'cat.png', 'image/png')], { pasted: false, held: 0 });
  assert.equal(got.files[0], doc);
  assert.equal(got.files[1].name, 'cat.png');
});

test('the message box takes paste and drop through addFiles', async () => {
  const chat = (await readFile(new URL('../src/ui/chat.js', import.meta.url), 'utf8')).replace(/\r/g, '');
  assert.match(chat, /addEventListener\('paste'/);
  assert.match(chat, /addEventListener\('drop'/);
  assert.match(chat, /addFiles\(got\.files\)/);
});
