import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createScreenGuard, detectWall, wallMessage } from '../src/server/screenSafety.js';

const SHOWN = { width: 1280, height: 720 };
const looked = (lines = [{ text: 'Desktop' }]) => { const g = createScreenGuard(); g.sawScreen(lines); return g; };

test('LT-3: a click, key, scroll or typing before any screenshot is refused with "look first"', () => {
  for (const name of ['computer_click', 'computer_type', 'computer_key', 'computer_scroll']) {
    const g = createScreenGuard();
    const said = g.checkComputer(name, { x: 0, y: 1 }, SHOWN);
    assert.match(said, /Nothing was done\. Look first: take a computer_screenshot/, name);
  }
});

test('LT-3: the owner\'s case, a click at 0,1 before a screenshot, is refused', () => {
  assert.match(createScreenGuard().checkComputer('computer_click', { x: 0, y: 1 }, null), /Look first/);
});

test('LT-3: after a screenshot an ordinary click goes ahead', () => {
  assert.equal(looked().checkComputer('computer_click', { x: 640, y: 360 }, SHOWN), null);
  assert.equal(looked().checkComputer('computer_type', { text: 'hello' }, SHOWN), null);
});

test('LT-3: a click in the outer 2 px of the screen is refused as a guess, even after a screenshot', () => {
  for (const [x, y] of [[0, 1], [1, 1], [0, 0], [1, 300], [300, 1], [1279, 300], [300, 719], [1280, 720]]) {
    assert.match(looked().checkComputer('computer_click', { x, y }, SHOWN), /outer 2 pixels.*probably a guess/, `${x},${y}`);
  }
  assert.equal(looked().checkComputer('computer_click', { x: 2, y: 2 }, SHOWN), null);
});

test('LT-3: a click, key press or scroll changes the screen, so the next action needs a new screenshot', () => {
  for (const name of ['computer_click', 'computer_key', 'computer_scroll']) {
    const g = looked();
    g.acted(name);
    assert.match(g.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), /Look first/, name);
    g.sawScreen([{ text: 'Desktop' }]);
    assert.equal(g.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), null, `${name} then a new screenshot`);
  }
  const g = looked();
  g.acted('computer_type');
  assert.equal(g.checkComputer('computer_key', { keys: ['Enter'] }, SHOWN), null, 'typing alone does not move things');
});

test('LT-3: tools that are not computer actions are never held by the screen rule', () => {
  const g = createScreenGuard();
  assert.equal(g.checkComputer('computer_screenshot', {}, null), null);
  assert.equal(g.checkComputer('run_command', {}, null), null);
});

test('LT-3: wall detection - CAPTCHA addresses and words', () => {
  const urls = ['https://www.instagram.com/auth_platform/recaptcha', 'https://example.com/recaptcha/', 'https://x.com/account/challenge?x=1', 'https://www.instagram.com/challenge/', 'https://site.com/checkpoint/', 'https://example.com/cdn-cgi/challenge-platform/h/b', 'https://www.google.com/sorry/index?continue=x'];
  for (const url of urls) assert.equal(detectWall({ url, title: '', text: '' })?.kind, 'captcha', url);
  for (const text of ['Select all images with traffic lights', 'Verify you are human', "I'm not a robot", 'Just a moment...', 'Checking your browser before accessing', 'Protected by hCaptcha', 'Cloudflare Turnstile']) {
    assert.equal(detectWall({ url: 'https://example.com/', text })?.kind, 'captcha', text);
  }
});

test('LT-3: wall detection - sign-in pages', () => {
  assert.equal(detectWall({ url: 'https://www.instagram.com/accounts/login/', text: '' })?.kind, 'login');
  assert.equal(detectWall({ url: 'https://example.com/signin?next=/a', text: '' })?.kind, 'login');
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Please log in to continue' })?.kind, 'login');
  assert.equal(detectWall({ url: 'https://example.com/home', text: 'Welcome', elements: [{ ref: 1, kind: 'field (password)', label: 'Password' }] })?.kind, 'login');
});

test('LT-3: ordinary pages are not walls', () => {
  assert.equal(detectWall({ url: 'https://www.instagram.com/depilexgroup/', title: 'Depilex', text: 'Posts 120\nFollowers 1M\nLog in\nSign up', elements: [{ ref: 1, kind: 'link', label: 'Log in' }] }), null);
  assert.equal(detectWall({ url: 'https://blog.example.com/captcha-history-of-the-web', text: 'A history of tests' }), null);
  assert.equal(detectWall({ url: 'https://example.com/', text: 'Check out our login page design' }), null);
});

test('LT-3: the browser panel on a CAPTCHA page refuses click and type, not reading', () => {
  const g = createScreenGuard();
  assert.equal(g.checkPanel('browser_click'), null, 'no page read yet');
  const wall = g.sawPage({ url: 'https://www.instagram.com/auth_platform/recaptcha', title: 'Instagram', text: 'Select all images with a bus', elements: [] });
  assert.equal(wall.kind, 'captcha');
  for (const name of ['browser_click', 'browser_type']) {
    const said = g.checkPanel(name);
    assert.match(said, /instagram\.com is showing a CAPTCHA or bot check/);
    assert.match(said, /does not click, type into or solve CAPTCHAs/);
    assert.match(said, /in your own browser/);
  }
  assert.equal(g.checkPanel('browser_read'), null);
  assert.equal(g.checkPanel('browser_open'), null);
  assert.match(g.wallNote(wall), /Nothing was done/);
  // a later page that is not a wall frees the panel
  g.sawPage({ url: 'https://www.instagram.com/', title: 'Instagram', text: 'Welcome', elements: [] });
  assert.equal(g.checkPanel('browser_click'), null);
});

test('LT-3: a sign-in page in the panel refuses typing and clicking, with the sign-in words', () => {
  const g = createScreenGuard();
  g.sawPage({ url: 'https://www.instagram.com/accounts/login/', title: 'Login', text: 'Log in', elements: [{ ref: 2, kind: 'field (password)', label: 'Password' }] });
  assert.match(g.checkPanel('browser_type'), /showing a sign-in page.*does not type sign-ins.*please sign in/s);
});

test('LT-3: a CAPTCHA on the screen refuses computer actions after a screenshot; a Sign in button on screen does not', () => {
  const g = createScreenGuard();
  const wall = g.sawScreen([{ text: 'Select all images with traffic lights' }, { text: 'VERIFY' }]);
  assert.equal(wall.kind, 'captcha');
  for (const name of ['computer_click', 'computer_type', 'computer_key', 'computer_scroll']) {
    assert.match(g.checkComputer(name, { x: 500, y: 500 }, SHOWN), /CAPTCHA or bot check on the screen/, name);
  }
  assert.equal(g.sawScreen([{ text: 'Notes' }, { text: 'Sign in' }, { text: 'Please sign in' }]), null);
  assert.equal(g.checkComputer('computer_click', { x: 500, y: 500 }, SHOWN), null);
});

test('LT-3: wallMessage names the site and tells the model to stop that path', () => {
  const said = wallMessage({ kind: 'login', host: 'instagram.com', why: 'a sign-in page' });
  assert.match(said, /instagram\.com wants a sign-in: please sign in in your own browser/);
  assert.match(said, /Do not try another way round it/);
});

test('LT-3: app.js really calls the guard before each computer and browser action', () => {
  const src = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(src, /screenGuard\.checkComputer\(name, parsed, lastShown\)/);
  assert.match(src, /screenGuard\.checkPanel\(name\)/);
  assert.match(src, /screenGuard\.sawScreen\(lines\)/);
  assert.match(src, /screenGuard\.sawPage\(answer\.page\)/);
  for (const n of ['computer_click', 'computer_key', 'computer_scroll']) assert.ok(src.includes(n));
  assert.equal((src.match(/screenGuard\.acted\(name\)/g) ?? []).length, 3);
});
