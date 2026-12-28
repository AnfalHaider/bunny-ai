import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodePng, scalePicture, onWhite } from '../src/server/documents.js';
import { powershellPath } from '../src/server/safeExec.js';

// A picture with a clear background and dark text, made into a JPEG, must stay readable: light behind the text. JPEG has no transparency.
/** 400x200, clear all over but for a dark block in the middle (the "text"). */
function clearWithDarkText() {
  const width = 400; const height = 200;
  const data = Buffer.alloc(width * height * 4);
  for (let y = 80; y < 120; y += 1) for (let x = 150; x < 250; x += 1) data.set([20, 20, 20, 255], (y * width + x) * 4);
  return encodePng({ data, width, height, channels: 4 });
}

test('the .NET way: a clear background comes out white behind dark text', { skip: process.platform !== 'win32' }, async () => {
  const out = await scalePicture(clearWithDarkText(), { maxSide: 200, quality: 0.8 });
  const dir = mkdtempSync(join(tmpdir(), 'bunny-white-'));
  try {
    const file = join(dir, 'out.jpg'); writeFileSync(file, out.data);
    const read = `Add-Type -AssemblyName System.Drawing; $b = New-Object System.Drawing.Bitmap '${file.replaceAll("'", "''")}'; "$($b.GetPixel(5,5).R) $($b.GetPixel(100,50).R)"; $b.Dispose()`;
    const [behind, text] = execFileSync(powershellPath() ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', read], { encoding: 'utf8' }).trim().split(' ').map(Number);
    assert.ok(behind > 240, `behind the text: ${behind}`);
    assert.ok(text < 60, `the text: ${text}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// The other way runs inside Electron, which these tests do not: its one step of its own is tested here, on raw pixels.
test('the Electron way lays its pixels (premultiplied BGRA) on white before the JPEG', () => {
  const pixels = Buffer.from([0, 0, 0, 0, 20, 20, 20, 255, 0, 0, 100, 128]);
  assert.deepEqual([...onWhite(pixels)], [255, 255, 255, 255, 20, 20, 20, 255, 127, 127, 227, 255]);
});
