// The bunny that reacts to the mouse: when she lives, when she is calm, and that in a chat she covers no text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bunnyMode, chatPlace } from '../src/ui/bunny.js';

test('she follows the mouse only when the switch is on, there is a mouse and no less motion is asked for', () => {
  const live = { on: true, touchOnly: false, reduced: false };
  assert.equal(bunnyMode(live), 'live');
  assert.equal(bunnyMode({ ...live, on: false }), 'off');
  assert.equal(bunnyMode({ ...live, touchOnly: true }), 'touch');
  assert.equal(bunnyMode({ ...live, reduced: true }), 'reduced');
});

test('in a chat she is shown only at the end of a finished reply, with room above the box for all that shows of her', () => {
  const ok = { atEnd: true, finished: true, blocked: false, gap: 72, windowHeight: 800 };
  assert.equal(chatPlace(ok), true);
  for (const change of [{ atEnd: false }, { finished: false }, { blocked: true }, { gap: 68 }, { windowHeight: 559 }]) assert.equal(chatPlace({ ...ok, ...change }), false, JSON.stringify(change));
});

test('one line in chat.js mounts her; she takes no click, the box covers what is below its edge, and the switch is a setting of Look and feel', async () => {
  const read = async (p) => (await readFile(new URL(`../${p}`, import.meta.url), 'utf8')).replace(/\r/g, '');
  assert.equal((await read('src/ui/chat.js')).match(/mountBunny\(/g).length, 1);
  const css = await read('docs/design/bunny-app-bindings.css');
  assert.match(css, /\.peek-anchor\.is-live svg \{[^}]*clip-path/);
  assert.match(css, /\.peek-anchor\.is-away svg \{ visibility: hidden; \}/);
  assert.match(css, /\.peek-anchor svg \{[^}]*pointer-events: none/);
  assert.match(await read('src/ui/settings.html'), /data-key="bunnyReacts" data-default="true"/);
  assert.match(await read('src/server/settingKeys.js'), /'bunnyReacts'/);
  const own = await read('src/ui/bunny.js');
  assert.doesNotMatch(own, /fetch\(|localStorage|sendBeacon|XMLHttpRequest/); // where the mouse is stays in the page
  assert.match(own, /visibilitychange/);
});

// a stand-in page: every element takes a style and attributes; frames and timers are run by hand
function standIn(t) {
  const timers = new Map(); const frames = []; let now = 0; let nextId = 1;
  const listeners = {};
  const on = (name) => (ev, fn) => { (listeners[`${name}:${ev}`] ||= []).push(fn); };
  const classes = () => { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c), toggle: (c, v) => (v ?? !s.has(c)) ? s.add(c) : s.delete(c) }; };
  const el = () => { const kids = {}; return { style: {}, attrs: {}, classList: classes(), setAttribute(k, v) { this.attrs[k] = v; }, querySelector: (q) => (kids[q] ||= el()), closest: () => null, getClientRects: () => [1], getBoundingClientRect: () => ({ left: 100, top: 100, width: 150, height: 128 }) }; };
  const saved = {};
  const set = (k, v) => { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); };
  set('performance', { now: () => now });
  set('setTimeout', (fn, ms) => { timers.set(nextId, { fn, at: now + ms }); return nextId++; });
  set('clearTimeout', (id) => timers.delete(id));
  set('requestAnimationFrame', (fn) => { frames.push(fn); return frames.length; });
  set('cancelAnimationFrame', () => { frames.length = 0; });
  set('window', { addEventListener: on('window'), removeEventListener: () => {} });
  set('document', { hidden: false, addEventListener: on('document'), removeEventListener: () => {}, documentElement: { dataset: {} } });
  const run = (ms) => { for (let end = now + ms; now < end;) { now += 16; for (const [id, x] of [...timers]) if (x.at <= now) { timers.delete(id); x.fn(); } for (const f of frames.splice(0)) f(now); } };
  t.after(() => { for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  return { el, run, timers, frames, emit: (key, e) => (listeners[key] ?? []).forEach((f) => f(e)) };
}

test('every mood runs on a stand-in page, the frames stop when nothing moves, and leaving clears every timer', async (t) => {
  const { Bunny } = await import('../src/ui/bunny.js');
  const page = standIn(t);
  const host = page.el();
  const input = { addEventListener: () => {}, removeEventListener: () => {} };
  const bunny = new Bunny(host, { input, date: '6-1', hour: 12 });
  const mouse = (x, y) => { page.emit('window:pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }); page.run(16); };
  for (let x = 0; x < 600; x += 90) mouse(x, 190);
  for (const act of ['goPet', 'endPet', 'goDizzy', 'goPleased', 'endPleased', 'goSleep', 'wake', 'popSide', 'worry', 'replyDone', 'typed', 'pullCarrot']) { bunny[act](); page.run(400); }
  for (const kind of ['soft', 'duck']) { bunny.goShy(kind); page.run(6000); }
  for (const name of ['wink', 'ear', 'tongue', 'popside', 'yawn']) { bunny.mood = 'rest'; bunny.cheeky(name); page.run(2500); }
  for (const prop of ['carrot', 'glasses']) { bunny.startProp(prop, 3000); page.run(5000); }
  page.run(30_000);
  assert.ok(host.querySelector('svg').querySelector('.all').style.transform, 'she was drawn');
  bunny.destroy();
  assert.equal(page.frames.length, 0);
  page.run(200_000);
  assert.equal(page.timers.size, 0, 'nothing is left waiting');
});

test('mounted on the page she comes alive, goes calm with the switch or a hidden window, and comes back', async (t) => {
  const { mountBunny } = await import('../src/ui/bunny.js');
  const page = standIn(t);
  const watchers = [];
  Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, writable: true, value: class { constructor(fn) { this.fn = fn; } observe(node) { watchers.push({ node, fn: this.fn }); } } });
  t.after(() => delete globalThis.MutationObserver);
  const thread = { ...page.el(), scrollTop: 0, clientHeight: 500, scrollHeight: 500, addEventListener: () => {} };
  const list = { lastElementChild: null, querySelector: () => null };
  const input = { addEventListener: () => {}, removeEventListener: () => {} };
  const root = document.documentElement;
  document.getElementById = (id) => ({ thread, messages: list, input }[id] ?? null);
  window.innerHeight = 800;
  const anchor = page.el();
  anchor.innerHTML = 'calm figure';
  const main = { ...page.el(), querySelector: () => null };
  main.classList.add('is-empty');
  mountBunny({ anchor, main });
  page.run(1000);
  const live = () => anchor.classList.contains('is-live') && anchor.innerHTML.startsWith('<svg');
  const change = () => { watchers.find((w) => w.node === root).fn(); page.run(100); };
  assert.ok(live(), 'alive on a new chat');
  page.emit('window:pointermove', { clientX: 400, clientY: 300, pointerType: 'mouse' });
  page.run(200);
  root.dataset.bunny = 'calm';
  change();
  assert.deepEqual([anchor.classList.contains('is-live'), anchor.innerHTML], [false, 'calm figure']);
  root.dataset.bunny = '';
  change();
  assert.ok(live(), 'alive again after the switch');
  for (const hidden of [true, false]) { document.hidden = hidden; page.emit('document:visibilitychange', {}); page.run(100); assert.equal(live(), !hidden); }
  main.classList.remove('is-empty'); // a chat: she waits until a reply has ended
  change();
  assert.ok(anchor.classList.contains('in-chat') && anchor.classList.contains('is-away'));
});

test('ducked while nobody can see her, she comes up again with the next reply; her hat needs no mouse', async (t) => {
  const { Bunny } = await import('../src/ui/bunny.js');
  const page = standIn(t);
  const host = page.el();
  const bunny = new Bunny(host, { input: { addEventListener: () => {}, removeEventListener: () => {} }, date: '12-31', hour: 12 });
  page.run(100);
  assert.ok(host.querySelector('svg').querySelector('.party').style.transform, 'the hat is drawn before the mouse moves');
  const svg = host.querySelector('svg');
  bunny.goShy('duck');
  svg.closest = () => ({}); // scrolled up: she is put away while ducked
  page.run(10_000);
  bunny.carrotAway = true;
  svg.closest = () => null;
  bunny.replyDone();
  assert.deepEqual([bunny.mood, bunny.ov, bunny.carrotAway], ['rest', {}, false]);
  bunny.destroy();
});
