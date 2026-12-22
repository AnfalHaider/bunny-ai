/**
 * Computer use for Bunny AI.
 *
 * Provides screenshot, click, type, key, hotkey, scroll, drag and wait
 * operations against the local desktop. Implemented with PowerShell on
 * Windows (no third-party dependencies) so Bunny AI can see and drive the
 * machine it runs on — behind an explicit per-session permission gate.
 */

import { exec, execFile } from 'node:child_process';
import { writeFile, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { powershellPath } from './safeExec.js';

/**
 * S-K1: the key names a model may press. Everything else is refused before any PowerShell runs: a key name was once put,
 * unescaped, into the script text, so a name with a quote in it ran as PowerShell.
 */
export const KEY_CODES = Object.freeze({
  enter: '{ENTER}', return: '{ENTER}', tab: '{TAB}', esc: '{ESC}', escape: '{ESC}',
  space: ' ', backspace: '{BACKSPACE}', delete: '{DELETE}',
  up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}',
  home: '{HOME}', end: '{END}', pageup: '{PGUP}', pagedown: '{PGDN}',
  f1: '{F1}', f2: '{F2}', f3: '{F3}', f4: '{F4}', f5: '{F5}', f6: '{F6}', f7: '{F7}', f8: '{F8}', f9: '{F9}', f10: '{F10}', f11: '{F11}', f12: '{F12}',
  ctrl: '^', alt: '%', shift: '+', // no win: SendKeys has no Windows key, so it is refused in words (below) and never sent
});
const MODIFIERS = new Set(['ctrl', 'alt', 'shift']);
export const MAX_KEYS = 6;
export const MAX_TYPED = 20_000; // a typed text travels in an environment variable (the whole block is limited to about 32,000 characters)
export const ALLOWED_KEYS_TEXT = `Allowed keys: ${Object.keys(KEY_CODES).join(', ')}, a single letter a-z, a single digit 0-9. At most ${MAX_KEYS} keys, e.g. ["ctrl","s"].`;

/** The SendKeys string for a list of key names, or throws an Error that names the allowed keys. Pure: runs nothing. */
export function keysToSendKeys(keys) {
  if (!Array.isArray(keys) || !keys.length) throw new Error(`Say which keys to press. ${ALLOWED_KEYS_TEXT}`);
  if (keys.length > MAX_KEYS) throw new Error(`Too many keys (${keys.length}). ${ALLOWED_KEYS_TEXT}`);
  const codes = keys.map((k) => {
    const name = typeof k === 'string' ? k.trim().toLowerCase() : '';
    if (name === 'win' || name === 'windows' || name === 'super' || name === 'meta' || name === 'cmd') throw new Error(`The Windows key can't be pressed from Bunny. Open things by clicking them, or use another key. ${ALLOWED_KEYS_TEXT}`);
    if (Object.hasOwn(KEY_CODES, name)) return { name, code: KEY_CODES[name] };
    if (/^[a-z0-9]$/.test(name)) return { name, code: name };
    throw new Error(`"${String(k).replace(/[^\x20-\x7e]/g, '?').slice(0, 20)}" is not a key Bunny presses. ${ALLOWED_KEYS_TEXT}`);
  });
  // modifiers go first and only before a last key that is not itself a modifier
  const last = codes[codes.length - 1];
  const front = codes.slice(0, -1);
  if (front.some((c) => !MODIFIERS.has(c.name)) ) throw new Error(`Only ctrl, alt and shift may come before the last key. ${ALLOWED_KEYS_TEXT}`);
  return front.map((c) => c.code).join('') + last.code;
}

/** A live computer-use session: tracks the last screenshot and state. `run` is the PowerShell runner (a test passes a stub). */
export const PANEL_PAGE_ERROR = 'ERROR: use browser_screenshot for the page. The browser panel shows a page from this reply, and a picture of the whole screen is not how it is checked. Next step: browser_screenshot (width 390 for a phone, 1280 for a desktop).';

/**
 * v0.1.20 piece E: while the browser panel shows a page from this reply, computer_screenshot (the whole desktop) is refused: it is for other programs, never for checking a page.
 * The server calls mark(chatId) after a browser_open / browser_read, clear(chatId) when the reply ends, and refusal(chatId) before a computer_screenshot.
 */
export function createPanelGuard() {
  const shown = new Set();
  return { mark: (id) => { shown.add(id); }, clear: (id) => { shown.delete(id); }, refusal: (id) => (shown.has(id) ? PANEL_PAGE_ERROR : null) };
}

export function createComputerStore({ run = null } = {}) {
  const runPowerShellOut = run ?? realPowerShellOut;
  const runPowerShell = (script, env) => runPowerShellOut(script, env).then(() => undefined);
  const num = (v, what) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${what} must be a number.`); return Math.round(n); };
  const sessions = new Map();

  async function getSession(id) {
    if (!sessions.has(id)) {
      sessions.set(id, {
        id,
        lastScreenshot: null,
        lastScreenshotTime: 0,
        createdAt: Date.now(),
      });
    }
    return sessions.get(id);
  }

  /** Take a screenshot of the primary monitor and return it as base64 PNG. */
  async function screenshot(sessionId) {
    const path = join(os.tmpdir(), `bunny-computer-${randomUUID()}.png`);
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bitmap = New-Object System.Drawing.Bitmap($screen.Width, $screen.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($screen.Left, $screen.Top, 0, 0, $screen.Size)
$bitmap.Save($env:BUNNY_OUT, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
`;
    await runPowerShell(ps, { BUNNY_OUT: path });
    const data = await readFile(path);
    try { await unlink(path); } catch { /* best effort cleanup */ } // LT-3: it used to be emptied and left behind
    const sess = await getSession(sessionId);
    sess.lastScreenshot = null; // the file is gone: nothing may point at it
    sess.lastScreenshotTime = Date.now();
    return {
      path,
      data: data.toString('base64'),
      width: 0,
      height: 0,
    };
  }

  /** Click at screen coordinates. */
  async function click(sessionId, { x, y, button = 'left', count = 1 }) {
    let flags;
    switch (button) {
      case 'left': flags = '0x0002,0x0004'; break;
      case 'right': flags = '0x0008,0x0010'; break;
      case 'middle': flags = '0x0020,0x0040'; break;
      default: flags = '0x0002,0x0004';
    }
    const ps = `
${DPI_AWARE}
Add-Type -AssemblyName System.Windows.Forms
$cursor = New-Object System.Drawing.Point(${num(x, 'x')},${num(y, 'y')})
[System.Windows.Forms.Cursor]::Position = $cursor
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo);
}
"@
${Array.from({ length: Math.max(1, Math.min(3, Number(count) || 1)) },
    () => flags.split(',').map((f) => `[Win32]::mouse_event(${f}, 0, 0, 0, 0)`).join('\n')).join('\nStart-Sleep -Milliseconds 60\n')}
`;
    await runPowerShell(ps);
    return { ok: true, x, y, button, count };
  }

  /** Turn the mouse wheel over a screen position. */
  async function scroll(sessionId, { x, y, direction = 'down', amount = 5 }) {
    const steps = Math.max(1, Math.min(30, Math.round(Number(amount) || 5)));
    const delta = (direction === 'up' ? 1 : -1) * 120 * steps;
    await runPowerShell(`
${DPI_AWARE}
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${num(x, 'x')},${num(y, 'y')})
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class BunnyWheel { [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, int extra); }
"@
[BunnyWheel]::mouse_event(0x0800, 0, 0, ${delta}, 0)
`);
    return { ok: true, x, y, direction, steps };
  }

  /** Type text at the current cursor position. */
  async function typeText(sessionId, { text }) {
    // SendKeys reads + ^ % ~ ( ) { } [ ] as commands: wrap each in braces so it is typed as itself.
    // S-K1: the text goes in an environment variable, never into the script
    const escaped = String(text ?? '').replace(/\u0000/g, '').replace(/[+^%~(){}[\]]/g, '{$&}').replace(/\r?\n/g, '{ENTER}');
    if (escaped.length > MAX_TYPED) throw new Error(`Type at most ${MAX_TYPED} characters at a time.`);
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait($env:BUNNY_KEYS)
`;
    await runPowerShell(ps, { BUNNY_KEYS: escaped });
    return { ok: true, text };
  }

  /** Press a key or hotkey. S-K1: the names are checked against the allow-list first, and the keys travel in an environment variable. */
  async function key(sessionId, { keys }) {
    const sendKeys = keysToSendKeys(keys); // throws (and nothing runs) for any name that is not allowed
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait($env:BUNNY_KEYS)
`;
    await runPowerShell(ps, { BUNNY_KEYS: sendKeys });
    return { ok: true, keys };
  }

  /** Wait for a duration in milliseconds. */
  async function wait(sessionId, { ms }) {
    await new Promise((r) => setTimeout(r, ms));
    return { ok: true, ms };
  }

  /** Reset: release any held keys/buttons. */
  async function reset(sessionId) {
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait("")
`;
    await runPowerShell(ps);
    return { ok: true };
  }

  /**
   * The whole screen for the model: the full picture on disk (for reading its
   * words) and a copy at most maxWidth wide (to show), with the scale between them.
   */
  async function capture({ maxWidth = 1280 } = {}) {
    const id = randomUUID();
    const full = join(os.tmpdir(), `bunny-screen-${id}.png`);
    const small = join(os.tmpdir(), `bunny-screen-${id}-small.png`);
    const out = await runPowerShellOut(`
${DPI_AWARE}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($s.Width, $s.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($s.Left, $s.Top, 0, 0, $s.Size)
$bmp.Save($env:BUNNY_FULL, [System.Drawing.Imaging.ImageFormat]::Png)
$scale = [Math]::Min(1.0, [double]$env:BUNNY_MAXW / $s.Width)
$w = [int]($s.Width * $scale); $h = [int]($s.Height * $scale)
$sm = New-Object System.Drawing.Bitmap($w, $h)
$g2 = [System.Drawing.Graphics]::FromImage($sm)
$g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g2.DrawImage($bmp, 0, 0, $w, $h)
$sm.Save($env:BUNNY_SMALL, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $g2.Dispose(); $sm.Dispose()
Write-Output ("SIZE " + $s.Width + " " + $s.Height + " " + $w + " " + $h)
`, { BUNNY_FULL: full, BUNNY_SMALL: small, BUNNY_MAXW: String(num(maxWidth, 'maxWidth')) });
    const m = /SIZE (\d+) (\d+) (\d+) (\d+)/.exec(out);
    if (!m) throw new Error('The screen could not be captured.');
    const [width, height, shownWidth, shownHeight] = m.slice(1).map(Number);
    const data = await readFile(small);
    await unlink(small).catch(() => {});
    return { fullPath: full, data: data.toString('base64'), width, height, shownWidth, shownHeight, scale: shownWidth / width };
  }

  const panelGuard = createPanelGuard();
  return { getSession, screenshot, click, type: typeText, key, wait, reset, capture, scroll, panelGuard };
}

const DPI_AWARE = `Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class BunnyDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
"@
[BunnyDpi]::SetProcessDPIAware() | Out-Null`;

/** Run a script from a file (no quoting trouble) and return what it printed. `env`: values the script reads as $env:NAME (never put model-given text in the script itself). */
async function realPowerShellOut(script, env = {}) {
  const file = join(os.tmpdir(), `bunny-ps-${randomUUID()}.ps1`);
  await writeFile(file, `﻿${script}`, 'utf8');
  try {
    return await new Promise((resolve, reject) => {
      execFile(powershellPath() ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
        { timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true, env: { ...process.env, ...env } },
        (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
    });
  } finally {
    await unlink(file).catch(() => {});
  }
}
