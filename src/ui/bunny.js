// The bunny over the message box, when "Bunny reacts to the mouse" is on. Drawn by Design (review-bunny-reacts-1230 and review-bunny-in-chat-1230).
// She is decoration only: no click, no sound, no words. Where the mouse is stays in this file's variables; nothing is stored or sent.

export const bunnyMode = ({ on, touchOnly, reduced }) => (!on ? 'off' : touchOnly ? 'touch' : reduced ? 'reduced' : 'live');

const CHAT_SHOWS = 65; // pixels of her that stand above the box in a chat
/** In a chat with messages: only at the end of a finished reply, where the space above the box is already empty. */
export const chatPlace = ({ atEnd, finished, blocked, gap, windowHeight }) => atEnd && finished && !blocked && gap >= CHAT_SHOWS + 4 && windowHeight >= 560;

const K = {
  SLEEP_MS: 60000,
  TAU: { gx: 42, gy: 42, hx: 240, hr: 260, eL: 200, eR: 200, lidL: 70, lidR: 70, tongue: 90, bL: 200, bR: 200, carrot: 200, glasses: 220 },
  GAZE_FULL: 120,             // px from her at which the eyes are fully turned (v1: 220)
  PUP: 2.3,                   // pupil travel inside the white, units (the white is 5.5 across its radius, the pupil 3)
  EYE_PUP: [1.2, 0.9],        // the whole eye also shifts a little with the pupils
  FAR: 260, SHY_SPEED: 2.2, SHY_CLOSE: 64, SHY_CHANCE: 0.8, SHY_SOFT_CHANCE: 0.4, SHY_COOL: 4000,
  DUCK_EARS: 62, DUCK_ALL: 140, DUCK_HOLD: 900, DUCK_MAX: 4000, PEEK_MS: 650,
  PLEASED_NEAR: 150, PLEASED_DWELL: 1100, PLEASED_MS: 3000, PLEASED_CHANCE: 0.8, PLEASED_COOL: 7000,
  TYPE_MS: 1800, LOSE_INTEREST_MS: 4000,
  IDLE_MIN: 6000, IDLE_MAX: 13000,
  PROP_FIRST: [40000, 90000], PROP_EVERY: [150000, 300000], PROP_FOR: [20000, 40000], GLASSES_ON_TYPING: 0.4,
  RISE: -12,                  // units she rises for the tongue and the carrot
};
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false });
const FOLD = { eL: -3, bL: 1, eR: 3, bR: 1, duck: -4, lidL: 0.5, lidR: 0.5 }; // her own two ears fold down over her eyes (no extra pair)
const FIELDS = ['gx', 'gy', 'hx', 'hr', 'eL', 'eR', 'duck', 'lidL', 'lidR', 'tongue', 'bL', 'bR', 'carrot', 'glasses', 'mouth', 'night', 'party'];
const REST = { gx: 0, gy: 0, hx: 0, hr: 0, eL: -9, eR: 26, duck: 0, lidL: 1, lidR: 1, tongue: 0, bL: 0, bR: 0, carrot: 0, glasses: 0, mouth: 0, night: 0, party: 0 };
K.TAU.mouth = 110; K.TAU.night = 260; K.TAU.party = 260;
Object.assign(K, { PET_HEAD: [58, -50, 24], PET_SLOW: 0.3, PET_TURNS: 4, PET_END: 1300, DIZZY_TURNS: 2.2, DIZZY_MIN_SPEED: 0.4, DIZZY_MS: 1600, CARROT_NEAR: 40, CARROT_COOL: 6000, CARROT_AWAY: 2200, WORRY_MS: 6000, NIGHT_FROM: 22, NIGHT_TO: 5 });

/* version 2: the same shapes plus: a body extension under the box (so she can rise), pupils, a tongue, two folded ears, a carrot with two paws, glasses */
const SVG = '<svg viewBox="0 0 150 128" aria-hidden="true"><g class="all">' +
  '<path d="M18 128c0-42 24-66 57-66s57 24 57 66Z" fill="#6a4fd8"/><rect x="18" y="120" width="114" height="44" fill="#6a4fd8"/>' +
  '<g class="eyes"><g class="lidL"><circle cx="54" cy="98" r="5.5" fill="#fff"/><circle class="pup pupL" cx="54" cy="98" r="3" fill="#2b2160"/></g>' +
  '<g class="lidR"><circle cx="96" cy="98" r="5.5" fill="#fff"/><circle class="pup pupR" cx="96" cy="98" r="3" fill="#2b2160"/></g></g>' +
  '<path class="eoL" fill="none" stroke="#4a34b4" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0"/><path class="eaL" fill="none" stroke="#6a4fd8" stroke-linecap="round" stroke-linejoin="round"/><path class="esL" fill="none" stroke="#cfc2ff" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path class="eoR" fill="none" stroke="#4a34b4" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0"/><path class="eaR" fill="none" stroke="#6a4fd8" stroke-linecap="round" stroke-linejoin="round"/><path class="esR" fill="none" stroke="#cfc2ff" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<g class="closeL"><path d="M47.5 99.5Q54 91.5 60.5 99.5" fill="none" stroke="#2b2160" stroke-width="3" stroke-linecap="round"/></g><g class="closeR"><path d="M89.5 99.5Q96 91.5 102.5 99.5" fill="none" stroke="#2b2160" stroke-width="3" stroke-linecap="round"/></g>' +
  '<g class="tongue"><path d="M70.5 112.5h9v4a4.5 4.5 0 0 1-9 0z" fill="#ff8fa8"/><path d="M75 114v5" stroke="#e0607f" stroke-width="1.2" stroke-linecap="round"/></g>' +
  '<g class="mouth"><ellipse cx="75" cy="118" rx="5" ry="6" fill="#3a1d5c"/></g>' +
  '<path class="nose" d="M70 107h10l-5 6Z" fill="#ffb68a"/>' +
  '<g class="night"><path d="M57 70C55 40 78 24 98 33C112 40 119 56 119 72L107 66C106 56 101 49 94 47L96 71Z" fill="#5547c9" stroke="#3b2f9a" stroke-width="1.2"/><rect x="53" y="63" width="46" height="10" rx="5" fill="#e4dcff"/><circle cx="119" cy="74" r="6.5" fill="#fff" stroke="#d6ccff" stroke-width="1"/><circle cx="76" cy="44" r="2" fill="#e4dcff"/><circle cx="90" cy="56" r="1.6" fill="#e4dcff"/><circle cx="68" cy="55" r="1.6" fill="#e4dcff"/></g>' +
  '<g class="party"><path d="M62 68L77 26L90 68Z" fill="#ffd166"/><path d="M67 56h20M70 46h13" stroke="#ff7a90" stroke-width="4"/><circle cx="77" cy="25" r="4.5" fill="#fff"/></g>' +
  '<g class="glasses"><circle cx="54" cy="98" r="10" fill="#fff" fill-opacity=".12" stroke="#e4dcff" stroke-width="2.2"/><circle cx="96" cy="98" r="10" fill="#fff" fill-opacity=".12" stroke="#e4dcff" stroke-width="2.2"/>' +
  '<path d="M64 97q11-5 22 0M44.5 96l-9-3M105.5 96l9-3" fill="none" stroke="#e4dcff" stroke-width="2.2" stroke-linecap="round"/></g>' +
  '<g class="carrot"><path d="M0 -7Q4 0 0 7L-46 1.6Q-51 0 -46 -1.6Z" fill="#ff9a3d"/><path d="M-14 -2.5l-1 5M-26 -1.6l-1 4M-37 -0.8l-1 2.6" stroke="#e67a1f" stroke-width="1.5" stroke-linecap="round"/><path d="M1 0l15-11-3.5 11 3.5 11z" fill="#5fbf6a"/><path d="M1 0l19-4-9 4 9 4z" fill="#4aa85a"/>' +
  '<circle cx="-18" cy="3" r="5.4" fill="#7d63ea"/><circle cx="-31" cy="4" r="5.4" fill="#7d63ea"/></g>' +
  '</g></svg>';

function compose(p) {
  const E = K.EYE_PUP, f = (v) => v.toFixed(2);
  const lg = (v) => Math.max(0.001, v);
  return {
    all: `translate(${f(p.hx)}px, ${f(p.duck + (p.popY || 0) + (p.biteY || 0))}px) rotate(${f(p.hr)}deg)`,
    eyes: `translate(${f(p.gx * E[0])}px, ${f(p.gy * E[1])}px)`,
    pupL: `translate(${f(p.gx * K.PUP)}px, ${f(p.gy * K.PUP)}px)`, pupR: `translate(${f(p.gx * K.PUP)}px, ${f(p.gy * K.PUP)}px)`,
    lidL: `scaleY(${f(clamp(p.lidL, 0.05, 1.2))})`, lidR: `scaleY(${f(clamp(p.lidR, 0.05, 1.2))})`,
    nose: `translate(${f(p.gx * 1.2 + (p.nose || 0))}px, ${f(p.gy * 0.7)}px)`,
    tongue: `scaleY(${f(lg(p.tongue))})`, mouth: `scaleY(${f(lg(p.mouth))})`,
    night: `translate(0px, ${f(-(1 - p.night) * 18)}px)`, party: `translate(0px, ${f(-(1 - p.party) * 18)}px) rotate(5deg)`,
    carrot: `translate(${f(127 - (p.biteX || 0))}px, ${f(112 + (1 - p.carrot) * 36)}px) rotate(7deg) scale(${f(lg(p.carrotLen == null ? 1 : p.carrotLen))}, 1)`,
    glasses: `translate(0px, ${f(-(1 - p.glasses) * 12)}px)`,
    _carrotOp: String(clamp(p.carrot * 1.6, 0, 1)), _glOp: String(clamp(p.glasses * 1.6, 0, 1)), _cLOp: String(clamp(1 - (clamp(p.lidL,0,1) - 0.08) / 0.2, 0, 1)), _cROp: String(clamp(1 - (clamp(p.lidR,0,1) - 0.08) / 0.2, 0, 1)), _lLOp: String(clamp((clamp(p.lidL,0,1) - 0.08) / 0.2, 0, 1)), _lROp: String(clamp((clamp(p.lidR,0,1) - 0.08) / 0.2, 0, 1)), _nOp: String(clamp(p.night * 4, 0, 1)), _pOp: String(clamp(p.party * 4, 0, 1)),
  };
}
/* One bendable ear: a stroked path (round cap and join), so it is today's ear when straight and cannot kink. P = straight spine, C = the covering curve (left ear; mirrored for the right). */
const EP = [[0, -13.5], [0, -30.5], [0, -47.5], [0, -64.5]], EC = [[0, -13.5], [-18, -72], [-44, -14], [8, 22]];
function earPts(side, rot, b, t0, t1, n) {
  const sx = side < 0 ? 1 : -1, r = (rot * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r), px = side < 0 ? 51.5 : 97.5;
  const P = EP.map((q, i) => [q[0] + (EC[i][0] * sx - q[0]) * b, q[1] + (EC[i][1] - q[1]) * b]);
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n, m = 1 - t;
    const x = m * m * m * P[0][0] + 3 * m * m * t * P[1][0] + 3 * m * t * t * P[2][0] + t * t * t * P[3][0];
    const y = m * m * m * P[0][1] + 3 * m * m * t * P[1][1] + 3 * m * t * t * P[2][1] + t * t * t * P[3][1];
    d += (i ? 'L' : 'M') + (px + x * cs - y * sn).toFixed(1) + ' ' + (78 + x * sn + y * cs).toFixed(1);
  }
  return d;
}
function writeEars(pt, p, cache) {
  for (const [side, S, rot, b] of [[-1, 'L', p.eL, p.bL], [1, 'R', p.eR, p.bR]]) {
    const key = rot.toFixed(1) + '|' + b.toFixed(2);
    if (cache && cache['ear' + S] === key) continue; if (cache) cache['ear' + S] = key;
    const d = earPts(side, rot, b, 0, 1, 26), w = 27 - 6 * b;
    pt['ea' + S].setAttribute('d', d); pt['ea' + S].setAttribute('stroke-width', w.toFixed(1));
    pt['eo' + S].setAttribute('d', d); pt['eo' + S].setAttribute('stroke-width', (w + 2.4).toFixed(1)); pt['eo' + S].setAttribute('stroke-opacity', b.toFixed(2));
    pt['es' + S].setAttribute('d', earPts(side, rot, b, 0.137, 0.941, 22)); pt['es' + S].setAttribute('stroke-width', (11 - 3 * b).toFixed(1));
  }
}
function parts(svg) {
  const g = (s) => svg.querySelector(s);
  const o = { all: g('.all'), eyes: g('.eyes'), pupL: g('.pupL'), pupR: g('.pupR'), lidL: g('.lidL'), lidR: g('.lidR'), nose: g('.nose'), tongue: g('.tongue'), closeL: g('.closeL'), closeR: g('.closeR'), carrot: g('.carrot'), glasses: g('.glasses'), mouth: g('.mouth'), night: g('.night'), party: g('.party'), eaL: g('.eaL'), eaR: g('.eaR'), eoL: g('.eoL'), eoR: g('.eoR'), esL: g('.esL'), esR: g('.esR') };
  const set = (el, origin, box) => { el.style.transformOrigin = origin; el.style.transformBox = box; el.style.willChange = 'transform'; };
  set(o.all, '75px 128px', 'view-box'); set(o.eyes, '0 0', 'view-box'); set(o.lidL, '54px 98px', 'view-box'); set(o.lidR, '96px 98px', 'view-box');
  set(o.pupL, '54px 98px', 'view-box'); set(o.pupR, '96px 98px', 'view-box'); set(o.nose, '75px 110px', 'view-box'); set(o.tongue, '75px 112px', 'view-box');
      set(o.mouth, '75px 112px', 'view-box');
  [o.carrot, o.glasses, o.night, o.party].forEach((el) => { el.style.transformBox = 'view-box'; el.style.transformOrigin = el === o.party ? '77px 68px' : '0 0'; el.style.willChange = 'transform, opacity'; });
  return o;
}
function writePose(pt, p, cache) {
  const c = compose(p);
  for (const k of ['all', 'eyes', 'pupL', 'pupR', 'lidL', 'lidR', 'nose', 'tongue', 'carrot', 'glasses', 'mouth', 'night', 'party']) {
    if (!cache || cache[k] !== c[k]) { pt[k].style.transform = c[k]; if (cache) cache[k] = c[k]; }
  }
  writeEars(pt, p, cache);
  const op = [['carrot', c._carrotOp], ['glasses', c._glOp], ['lidL', c._lLOp], ['lidR', c._lROp], ['closeL', c._cLOp], ['closeR', c._cROp], ['night', c._nOp], ['party', c._pOp]];
  for (const [k, v] of op) if (!cache || cache['o' + k] !== v) { pt[k].style.opacity = v; if (cache) cache['o' + k] = v; }
}
export class Bunny {
  constructor(host, opts = {}) {
    this.svg = host.querySelector('svg'); this.input = opts.input || null;
    const dnow = new Date(), md = opts.date || ((dnow.getMonth() + 1) + '-' + dnow.getDate()), hr = opts.hour != null ? opts.hour : dnow.getHours();
    this.isParty = md === '12-31' || md === '1-1'; this.isNight = hr >= K.NIGHT_FROM || hr < K.NIGHT_TO; // the PC's own clock; nothing is sent anywhere
    this.hatShown = this.isParty ? 'party' : this.isNight ? 'night' : null; this.hatAmt = this.hatShown ? 1 : 0; this.hatT = performance.now(); this.hatMoving = false; this.petN = 0; this.petDir = 0; this.petX = 0; this.petT0 = 0; this.spin = 0; this.spinT = 0; this.angPrev = null; this.carrotAway = false; this.carrotCool = 0; this.lastCarrotD = 1e9; this.worryUntil = 0; this.dizzyUntil = 0;
    this.p = parts(this.svg); this.cache = {};
    this.s = Object.assign({}, REST, { carrotLen: 1 }); this.t = Object.assign({}, REST); this.ov = {};
    this.raf = 0; this.last = 0; this.busy = false; this.mood = 'rest'; this.F = 1;
    this.px = -9999; this.py = -9999; this.pt = 0; this.v = 0; this.lastDist = 1e9;
    this.lastAct = performance.now(); this.typingUntil = 0; this.focused = false; this.shyCool = 0; this.pleasedCool = 0;
    this.blinkAt = 0; this.blinkTwice = false; this.wiggleUntil = 0; this.popAt = 0; this.glanceUntil = 0; this.glanceX = 0; this.flick = { L: 0, R: 0 };
    this.biteStart = 0; this.biteUntil = 0; this.carrotTarget = 1; this.prop = null; this.lastProp = null; this.propCool = 0; this.lastIdle = ''; this.lastShy = '';
    this.tauDuck = 260; this.timers = {}; this.seqT = [];
    this.tick = this.tick.bind(this); this.measure();
    this.on(window, 'pointermove', (e) => this.onMove(e), { passive: true });
    this.on(window, 'pointerdown', () => this.activity(), { passive: true });
    this.on(window, 'keydown', () => this.activity(), { passive: true });
    this.on(window, 'resize', () => this.measure()); this.on(window, 'scroll', () => this.measure(), { passive: true });
    this.on(document, 'visibilitychange', () => { if (!document.hidden) this.kick(); });
    if (this.input) {
      this.on(this.input, 'focus', () => { this.focused = true; this.aim(); this.kick(); });
      this.on(this.input, 'blur', () => { this.focused = false; this.aim(); this.kick(); });
      this.on(this.input, 'input', () => this.typed());
    }
    this.sleepCheck(); this.scheduleBlink(); this.scheduleIdle(); this.scheduleProp(true);
    this.aim(); writePose(this.p, this.s, this.cache); this.kick(); // the hat of the day is drawn without waiting for the mouse
  }
  on(t, ev, fn, o) { t.addEventListener(ev, fn, o); (this.offs ||= []).push(() => t.removeEventListener(ev, fn, o)); }
  destroy() { this.gone = true; (this.offs || []).forEach((f) => f()); Object.values(this.timers || {}).forEach(clearTimeout); this.clearSeq(); cancelAnimationFrame(this.raf); }
  shown() { return this.svg.getClientRects().length > 0 && !this.svg.closest('.is-away'); }
  canRun() { return !this.gone && !document.hidden && !this.busy && this.shown(); }
  measure() { this.rect = this.svg.getBoundingClientRect(); this.rectAt = performance.now(); }
  centre() { const r = this.rect, k = r.width / 150; return { x: r.left + 75 * k, y: r.top + 98 * k }; }
  later(ms, fn) { const id = setTimeout(() => { this.seqT = this.seqT.filter((x) => x !== id); if (this.canRun()) fn(); }, ms); this.seqT.push(id); }
  clearSeq() { (this.seqT || []).forEach(clearTimeout); this.seqT = []; }
  after(name, ms, fn) { clearTimeout(this.timers[name]); this.timers[name] = setTimeout(() => { if (this.canRun()) fn(); }, ms); }
  steps(list) { let t = 0; for (const [ms, fn] of list) { t += ms; this.later(t, () => { fn(); this.aim(); this.kick(); }); } }

  /* ----- input ----- */
  activity() { this.lastAct = performance.now(); if (this.mood === 'sleep') this.wake(); }
  onMove(e) {
    if (e.pointerType === 'touch' || !this.canRun()) return;
    const now = performance.now(); if (now - this.rectAt > 500) this.measure();
    const dt = now - this.pt;
    if (this.pt && dt > 0 && dt < 200) this.v = this.v * 0.5 + (Math.hypot(e.clientX - this.px, e.clientY - this.py) / dt) * 0.5; else this.v = 0;
    this.px = e.clientX; this.py = e.clientY; this.pt = now;
    const c = this.centre(), dist = Math.hypot(this.px - c.x, this.py - c.y), coming = dist < this.lastDist - 1; this.lastDist = dist;
    this.activity(); if (this.mood === 'sleep') return;
    const k = this.rect.width / 150, ux = (this.px - c.x) / k, uy = (this.py - c.y) / k;
    // dizzy: the mouse circles her quickly, 2.2 turns within 3 s (fast circling only; slower is just being curious)
    const ang = Math.atan2(this.py - c.y, this.px - c.x);
    if (this.angPrev != null && dist > 40 && dist < 260 && this.v > K.DIZZY_MIN_SPEED) {
      let d = ang - this.angPrev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      if (this.spin === 0 || Math.sign(d) === Math.sign(this.spin)) { this.spin += d; if (!this.spinT) this.spinT = now; } else { this.spin = d; this.spinT = now; }
      if (now - this.spinT > 4000) { this.spin = d; this.spinT = now; }
      if (now > (this.dizzyCool || 0) && Math.abs(this.spin) > Math.PI * 2 * K.DIZZY_TURNS && (this.mood === 'rest' || this.mood === 'pleased' || this.mood === 'pet')) { this.spin = 0; this.spinT = 0; this.angPrev = null; this.goDizzy(); return; }
    } else if (this.v <= K.DIZZY_MIN_SPEED) { this.spin = 0; this.spinT = 0; }
    this.angPrev = ang;
    // petting: slow strokes to and fro over her head (under 300 px/s, 4 turns of direction); never a click, read from the mouse position only
    const inHead = Math.abs(ux) < K.PET_HEAD[0] && uy > K.PET_HEAD[1] && uy < K.PET_HEAD[2];
    if (inHead && this.v < K.PET_SLOW && this.mood !== 'shy' && this.mood !== 'dizzy') {
      const mv = this.px - this.petX;
      if (Math.abs(mv) > 6 * k) { const dr = Math.sign(mv); if (this.petN === 0 || now - this.petT0 > 4000) { this.petN = 0; this.petT0 = now; } if (dr !== this.petDir) { this.petDir = dr; this.petN++; } this.petX = this.px; }
      if (this.petN >= K.PET_TURNS && this.mood !== 'pet') this.goPet();
      if (this.mood === 'pet') this.after('petEnd', K.PET_END, () => this.endPet());
    } else { if (!inHead) this.petN = 0; if (this.mood === 'pet' && (!inHead || this.v > 0.6)) this.endPet(); }
    // the carrot game: the mouse comes near her carrot and she pulls it away, cheeky
    if (this.prop === 'carrot' && this.mood === 'rest' && !this.carrotAway && now > this.carrotCool) {
      const cd = Math.hypot(ux - 28, uy - 3) * k; if (cd < Math.max(K.CARROT_NEAR, 42 * k) && cd < this.lastCarrotD - 1) this.pullCarrot(); this.lastCarrotD = cd;
    }
    if (now > this.shyCool && this.mood !== 'shy' && this.mood !== 'dizzy') {
      const fast = dist < K.FAR && this.v > K.SHY_SPEED, close = dist < K.SHY_CLOSE && coming && this.v > 0.3;
      if (fast || (close && this.mood !== 'pleased')) { if (Math.random() < K.SHY_CHANCE) { this.goShy(Math.random() < K.SHY_SOFT_CHANCE ? 'soft' : 'duck'); return; } this.shyCool = now + 1500; }
    }
    if (this.mood === 'pleased' && (dist > K.PLEASED_NEAR + 60 || this.v > 1.2)) this.endPleased();
    clearTimeout(this.timers.dwell);
    if (dist < K.PLEASED_NEAR && this.mood === 'rest') this.timers.dwell = setTimeout(() => this.dwelled(), K.PLEASED_DWELL);
    clearTimeout(this.timers.bored); this.timers.bored = setTimeout(() => { this.px = -9999; this.aim(); this.kick(); }, K.LOSE_INTEREST_MS);
    this.aim(); this.kick();
  }
  typed() {
    if (!this.canRun()) return; this.activity(); this.typingUntil = performance.now() + K.TYPE_MS;
    if (!this.prop && this.mood === 'rest' && performance.now() > this.propCool && Math.random() < K.GLASSES_ON_TYPING) this.startProp('glasses');
    this.aim(); this.kick(); this.after('type', K.TYPE_MS + 30, () => { this.aim(); this.kick(); });
  }

  /* ----- targets ----- */
  aim() {
    const t = this.t, now = performance.now(), T = Object.assign(t, REST, { eR: this.focused ? 9 : 26 });
    this.tauDuck = this.tauDuck || 260;
    if (this.mood === 'sleep') { Object.assign(T, { eL: -25, eR: 44, duck: 6, lidL: 0.06, lidR: 0.06, hr: -2 }); this.tauDuck = 900; }
    else if (this.mood === 'shy') Object.assign(T, this.ov);
    else if (this.mood === 'pleased') { const side = Math.sign(this.px - this.centre().x) || 1; Object.assign(T, { hr: 7 * side, hx: 1.5 * side, lidL: 0.4, lidR: 0.4, gy: 0.3, gx: 0.3 * side }); }
    else if (this.mood === 'pet') Object.assign(T, { lidL: 0.08, lidR: 0.08, hr: -5, duck: -3, eL: -24, eR: 42, gy: -0.2 }); // happy: eyes shut, head pushed up into the hand
    else if (this.mood === 'dizzy') Object.assign(T, { lidL: 0.9, lidR: 0.9, eL: -14, eR: 32 });
    else {
      if (now < this.worryUntil) Object.assign(T, { eL: -34, eR: 50, lidL: 0.75, lidR: 0.75, gy: 0.3, duck: 3 }); // ears droop when something went wrong; the written error stays where it is
      else if (now < this.typingUntil) { T.gy = 1; T.gx = 0; }
      else if (now < this.glanceUntil) { T.gx = this.glanceX; }
      else if (this.px > -9000) {
        const c = this.centre(), dx = this.px - c.x, dy = this.py - c.y, d = Math.hypot(dx, dy) || 1, st = Math.min(1, d / K.GAZE_FULL);
        T.gx = (dx / d) * st; T.gy = clamp((dy / d) * st, -1, 1);
        T.hx = T.gx * 3; T.hr = T.gx * 4;
        T.eL = -9 + (T.gx < 0 ? T.gx * 8 : T.gx * 2); T.eR = T.eR + (T.gx > 0 ? T.gx * 8 : T.gx * 2);
      }
      if (now < this.flick.L) T.eL += 10; if (now < this.flick.R) T.eR += 10;
      Object.assign(T, this.ov);
    }
    T.glasses = this.prop === 'glasses' ? 1 : 0;
    T.party = 0; T.night = 0; // hats: see the hat clock in tick (by time; the old hat leaves before a new one comes)
    const carrotOn = this.prop === 'carrot' && this.mood === 'rest' && !this.carrotAway;
    T.carrot = carrotOn ? 1 : 0; if (carrotOn && this.ov.duck == null) { T.duck = K.RISE; T.gy = 0.45; T.gx = 0; }
    if (this.carrotAway && this.mood === 'rest') Object.assign(T, { tongue: 1, lidR: 0.07, duck: K.RISE, hr: 5, gx: 0, gy: 0 }); // pulled away: tongue out, a wink
    this.lastTarget = T;
  }

  /* ----- shy ----- */
  goShy(kind) {
    this.clearSeq(); clearTimeout(this.timers.dwell); this.mood = 'shy'; this.shyAt = performance.now(); this.ov = {};
    // with any hat on she only ducks: ears over her eyes next to a cap and bobble is a crowded heap
    if (kind === 'soft' && !this.hatShown) {
      // ears fold over her eyes, then the right one lifts: she peeks between
      this.ov = FOLD; this.tauDuck = 150;
      this.steps([[0, () => {}], [1300, () => { this.ov = Object.assign({}, FOLD, { eR: 75, bR: 0, duck: -2, gx: 0.8, gy: 0.2, lidL: 0.5, lidR: 1 }); }],
        [1600, () => { this.ov = FOLD; }], [600, () => { this.ov = { eL: -4, eR: 20, bL: 0, bR: 0 }; this.tauDuck = 300; }],
        [600, () => { this.endShy(); }]]);
    } else {
      this.ov = { duck: K.DUCK_ALL }; this.tauDuck = 90; this.steps([[0, () => {}], [K.DUCK_HOLD, () => this.shyCheck()]]);
    }
  }
  shyCheck() {
    const now = performance.now(), c = this.centre(), dist = Math.hypot(this.px - c.x, this.py - c.y);
    if (this.v < 0.4 || dist > 200 || now - this.pt > 400 || now - this.shyAt > K.DUCK_MAX) {
      this.ov = { duck: K.DUCK_EARS }; this.tauDuck = 260; this.aim(); this.kick();
      this.steps([[K.PEEK_MS, () => { this.ov = { eL: -4 }; this.tauDuck = 320; }], [500, () => this.endShy(true)]]);
    } else this.later(300, () => this.shyCheck());
  }
  endShy(canPop) {
    this.mood = 'rest'; this.ov = {}; this.shyCool = performance.now() + K.SHY_COOL; this.aim(); this.kick();
    if (canPop && Math.random() < 0.4) this.popSide();
  }

  /* ----- cheeky: they come by chance; never two of the same kind in a row ----- */
  cheeky(name) {
    if (this.mood !== 'rest' || this.prop === 'carrot' && name === 'tongue') return;
    this.clearSeq(); this.lastIdle = name; const side = Math.random() < 0.5 ? -1 : 1;
    if (name === 'wink') { const L = side < 0; this.ov = { gx: 0, gy: 0, hr: 5 * -side, hx: 1.5 * -side }; this.ov[L ? 'lidL' : 'lidR'] = 0.07; this.steps([[0, () => {}], [750, () => { this.ov = {}; }]]); }
    else if (name === 'ear') { const k = side < 0 ? 'eL' : 'eR'; this.ov = { [k]: side < 0 ? -1 : 8, hr: 2 * -side }; this.wiggleUntil = performance.now() + 500; this.steps([[0, () => {}], [450, () => { this.ov[k] += side < 0 ? -9 : 9; }], [300, () => { this.ov[k] -= side < 0 ? -9 : 9; }], [450, () => { this.ov = {}; }]]); }
    else if (name === 'tongue') { this.ov = { duck: K.RISE, tongue: 1, lidL: 0.4, lidR: 0.4, hr: 5 * side, gx: 0, gy: 0 }; this.steps([[0, () => {}], [1100, () => { this.ov = {}; }]]); }
    else if (name === 'popside') this.popSide();
    else if (name === 'yawn') { this.ov = { duck: -10, mouth: 1, lidL: 0.1, lidR: 0.1, hr: -3, gy: -0.3 }; this.steps([[0, () => {}], [1800, () => { this.ov = {}; }]]); }
  }
  popSide() {
    if (this.mood === 'sleep') return; this.clearSeq(); const side = Math.random() < 0.5 ? -1 : 1; const m = this.mood; this.mood = m === 'shy' ? 'shy' : 'rest';
    this.ov = { duck: K.DUCK_ALL }; this.tauDuck = 110; this.mood = 'shy';
    this.steps([[0, () => {}], [450, () => { this.ov = { hx: 16 * side, duck: -5, hr: 7 * side, gy: 0.2 }; this.tauDuck = 130; }], [1000, () => { this.ov = {}; this.tauDuck = 300; }], [500, () => { this.mood = 'rest'; this.ov = {}; }]]);
  }

  /* ----- more: petting, dizzy, the carrot game, worry, the hop at the end of a reply ----- */
  goPet() { this.clearSeq(); this.ov = {}; clearTimeout(this.timers.pleased); this.mood = 'pet'; this.wiggleUntil = performance.now() + 1200; this.aim(); this.kick(); }
  endPet() { if (this.mood !== 'pet') return; this.mood = 'rest'; this.petN = 0; this.pleasedCool = performance.now() + 3000; this.aim(); this.kick(); }
  goDizzy() { this.clearSeq(); this.ov = {}; clearTimeout(this.timers.pleased); this.mood = 'dizzy'; this.dizzyUntil = performance.now() + K.DIZZY_MS; this.dizzyCool = performance.now() + 10000; this.aim(); this.kick(); this.after('dizzy', K.DIZZY_MS, () => { this.mood = 'rest'; this.shyCool = performance.now() + 1500; this.aim(); this.kick(); }); }
  pullCarrot() { this.carrotAway = true; this.carrotCool = performance.now() + K.CARROT_COOL; this.aim(); this.kick(); this.after('carrotBack', K.CARROT_AWAY, () => { this.carrotAway = false; this.aim(); this.kick(); }); }
  worry(ms) { if (this.gone) return; this.worryUntil = performance.now() + (ms || K.WORRY_MS); this.aim(); this.kick(); this.after('worry', (ms || K.WORRY_MS) + 50, () => { this.aim(); this.kick(); }); }
  replyDone() { // the chat calls this when a reply has ended: she comes up from behind the box with a hop
    if (this.gone) return; this.clearSeq(); this.mood = 'rest'; this.ov = {}; this.carrotAway = false; // a movement cut off while she was put away must not keep her down
    this.setBusy(false); this.s.duck = 70; this.tauDuck = 120; this.popAt = performance.now(); this.hopAmp = 14; this.aim(); this.kick();
  }

  /* ----- pleased, sleep, wake ----- */
  dwelled() { if (!this.canRun() || this.mood !== 'rest' || performance.now() < this.pleasedCool || Math.random() > K.PLEASED_CHANCE) return; this.goPleased(); }
  goPleased() { this.clearSeq(); this.ov = {}; this.mood = 'pleased'; this.wiggleUntil = performance.now() + 1400; this.aim(); this.kick(); this.after('pleased', K.PLEASED_MS, () => this.endPleased()); }
  endPleased() { if (this.mood !== 'pleased') return; this.mood = 'rest'; this.pleasedCool = performance.now() + K.PLEASED_COOL; this.aim(); this.kick(); }
  goSleep() { if (!this.canRun()) return; this.clearSeq(); this.ov = {}; this.mood = 'sleep'; this.aim(); this.kick(); }
  wake() { this.hopAmp = 9; this.mood = 'rest'; this.popAt = performance.now(); this.tauDuck = 120; this.aim(); this.kick(); }
  sleepCheck() {
    clearTimeout(this.timers.sleep);
    this.timers.sleep = setTimeout(() => { if (performance.now() - this.lastAct >= K.SLEEP_MS - 50 && this.mood === 'rest') this.goSleep(); this.sleepCheck(); }, Math.max(1000, K.SLEEP_MS - (performance.now() - this.lastAct)));
  }

  /* ----- props: at most one at a time, 20 to 40 s, minutes apart, never the same twice in a row ----- */
  startProp(kind, ms) {
    if (this.prop) return; this.prop = kind; this.lastProp = kind; clearTimeout(this.timers.propEnd);
    this.timers.propEnd = setTimeout(() => this.endProp(), ms || rand(K.PROP_FOR[0], K.PROP_FOR[1]));
    if (kind === 'carrot') { this.carrotTarget = 1; this.s.carrotLen = 1; this.after('nib', 1800, () => this.nibble()); }
    this.aim(); this.kick();
  }
  endProp() { clearTimeout(this.timers.propEnd); clearTimeout(this.timers.nib); this.prop = null; this.propCool = performance.now() + 60000; this.aim(); this.kick(); this.scheduleProp(); }
  scheduleProp(first) {
    clearTimeout(this.timers.prop); const r = first ? K.PROP_FIRST : K.PROP_EVERY;
    this.timers.prop = setTimeout(() => {
      if (this.canRun() && this.mood === 'rest' && !this.prop && performance.now() > this.typingUntil + 3000) this.startProp(this.lastProp === 'carrot' ? 'glasses' : this.lastProp === 'glasses' ? 'carrot' : (Math.random() < 0.5 ? 'carrot' : 'glasses'));
      else if (!this.prop) { this.scheduleProp(true); return; }
      this.scheduleProp();
    }, rand(r[0], r[1]) / this.F);
  }
  nibble() {
    if (this.prop !== 'carrot') return;
    if (this.mood === 'rest' && this.canRun()) { this.biteStart = performance.now(); this.biteUntil = this.biteStart + 3 * 280; this.carrotTarget = Math.max(0.45, this.carrotTarget * 0.8); this.wiggleUntil = this.biteUntil; this.kick(); }
    this.after('nib', rand(2800, 4800), () => this.nibble());
  }

  /* ----- small chances ----- */
  scheduleBlink() {
    clearTimeout(this.timers.blink);
    this.timers.blink = setTimeout(() => { if (this.canRun() && this.mood !== 'sleep' && this.mood !== 'shy') { this.blinkAt = performance.now(); this.blinkTwice = Math.random() < 0.12; this.kick(); } this.scheduleBlink(); }, rand(2500, 6500));
  }
  scheduleIdle() {
    clearTimeout(this.timers.idle);
    this.timers.idle = setTimeout(() => {
      if (this.canRun() && this.mood === 'rest' && performance.now() > this.typingUntil) {
        const opts = [['wink', 2], ['ear', 1.5], ['tongue', 1], ['popside', 1], ['soft', 1], ['flick', 1.2], ['glance', 1.2], ['wiggle', 1.1], ['yawn', this.isNight ? 3 : 0.4]].filter((o) => o[0] !== this.lastIdle);
        let r = Math.random() * opts.reduce((a, o) => a + o[1], 0), pick = opts[0][0]; for (const o of opts) { if ((r -= o[1]) <= 0) { pick = o[0]; break; } }
        const now = performance.now(); this.lastIdle = pick;
        if (pick === 'soft') this.goShy('soft');
        else if (pick === 'flick') { this.flick[Math.random() < 0.5 ? 'L' : 'R'] = now + 220; this.aim(); this.kick(); this.after('flick', 260, () => { this.aim(); this.kick(); }); }
        else if (pick === 'glance' && this.px < -9000) { this.glanceX = Math.random() < 0.5 ? -0.9 : 0.9; this.glanceUntil = now + 800; this.aim(); this.kick(); this.after('glance', 850, () => { this.aim(); this.kick(); }); }
        else if (pick === 'wiggle') { this.wiggleUntil = now + 700; this.kick(); }
        else this.cheeky(pick);
      }
      this.scheduleIdle();
    }, rand(K.IDLE_MIN, K.IDLE_MAX) / this.F);
  }

  /* ----- the one loop ----- */
  kick() { if (this.raf || !this.canRun()) return; this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  tick(now) {
    this.raf = 0; if (!this.canRun()) return;
    const dt = Math.min(50, now - this.last); this.last = now;
    const s = this.s, t = this.t, e = (tau) => 1 - Math.exp(-dt / tau);
    for (const k of FIELDS) { if (k === 'duck') continue; s[k] += (t[k] - s[k]) * e(this.mood === 'sleep' && (k === 'lidL' || k === 'lidR') ? 500 : K.TAU[k]); }
    s.duck += (t.duck - s.duck) * e(this.tauDuck);
    let busy = false;
    let blink = 1; const bt = now - this.blinkAt;
    if (this.blinkAt && bt < (this.blinkTwice ? 420 : 160)) { const ph = this.blinkTwice && bt > 230 ? bt - 230 : bt; blink = ph < 160 ? 1 - 0.92 * Math.sin((ph / 160) * Math.PI) : 1; busy = true; }
    const pt = now - this.popAt; let pop = 0, popY = 0;
    if (this.popAt && pt < 520) { const d = Math.exp(-pt / 110); popY = -(this.hopAmp || 9) * d * Math.cos(pt / 70); pop = d; busy = true; }
    let nose = 0; if (now < this.wiggleUntil) { nose = Math.sin(now * 0.055) * 1.3 * Math.min(1, (this.wiggleUntil - now) / 300); busy = true; }
    let biteX = 0, biteY = 0;
    if (now < this.biteUntil) { const ph = ((now - this.biteStart) % 280) / 280, b = Math.sin(ph * Math.PI); biteX = b * 3; biteY = b * 2.2; busy = true; }
    s.carrotLen += (this.carrotTarget - s.carrotLen) * e(260); if (Math.abs(this.carrotTarget - s.carrotLen) > 0.01) busy = true;
    const eff = Object.assign({}, s, { lidL: s.lidL * blink, lidR: s.lidR * blink, nose, popY, pop, biteX, biteY });
    if (now < this.dizzyUntil) { const fade = Math.min(1, (this.dizzyUntil - now) / 300); eff.gx = Math.cos(now * 0.011) * 0.95 * fade; eff.gy = Math.sin(now * 0.011) * 0.95 * fade; eff.hr += Math.sin(now * 0.007) * 4 * fade; busy = true; } // eyes circle about twice a second: no flashing
    // hat clock: by time, not by frames. One hat at a time: the old one goes up and out (300 ms), then the new one comes down (400 ms). Party hat wins over the nightcap.
    const want = this.isParty ? 'party' : this.isNight ? 'night' : null, dtH = this.hatMoving ? now - this.hatT : 0; this.hatT = now; this.hatMoving = false;
    if (this.hatShown !== want) { this.hatMoving = true; busy = true; if (this.hatShown) { this.hatAmt -= dtH / 300; if (this.hatAmt <= 0) { this.hatAmt = 0; this.hatShown = want; } } else { this.hatShown = want; this.hatAmt = 0; } }
    else if (this.hatShown && this.hatAmt < 1) { this.hatMoving = true; busy = true; this.hatAmt = Math.min(1, this.hatAmt + dtH / 400); }
    eff.night = this.hatShown === 'night' ? this.hatAmt : 0; eff.party = this.hatShown === 'party' ? this.hatAmt : 0;
    writePose(this.p, eff, this.cache);
    for (const k of FIELDS) if (Math.abs(s[k] - t[k]) > (k.startsWith('lid') || k === 'tongue' || k === 'bL' || k === 'bR' || k === 'carrot' || k === 'glasses' ? 0.01 : 0.04)) busy = true;
    if (busy) this.raf = requestAnimationFrame(this.tick);
  }

  setBusy(b) { if (this.gone) return; this.busy = b; if (b) { cancelAnimationFrame(this.raf); this.raf = 0; this.clearSeq(); this.mood = 'rest'; this.ov = {}; this.prop = null; this.s = Object.assign({}, REST, { carrotLen: 1 }); writePose(this.p, this.s, this.cache); } else { this.aim(); this.kick(); } }

}

const wants = (q) => Boolean(window.matchMedia?.(q).matches);

export function mountBunny({ anchor = document.querySelector('.peek-anchor'), main = document.getElementById('main') } = {}) {
  if (!anchor || !main) return;
  const root = document.documentElement;
  const thread = document.getElementById('thread');
  const list = document.getElementById('messages');
  const input = document.getElementById('input');
  const today = anchor.innerHTML; // the calm figure as index.html has it
  let bunny = null;
  let mode = '';
  let inChat = false;
  let waiting = 0;
  let endTimer = 0;
  let lastError = '';

  const build = () => {
    const next = document.hidden ? 'hidden' : bunnyMode({ on: root.dataset.bunny !== 'calm', touchOnly: wants('(hover: none)') && !wants('(any-hover: hover)'), reduced: root.dataset.motion === 'reduced' || wants('(prefers-reduced-motion: reduce)') });
    if (next === mode) return;
    mode = next;
    bunny?.destroy();
    bunny = null;
    anchor.innerHTML = mode === 'live' ? SVG : today;
    anchor.classList.toggle('is-live', mode === 'live');
    if (mode === 'live') bunny = new Bunny(anchor, { input });
  };

  const atEnd = () => thread.scrollTop + thread.clientHeight >= thread.scrollHeight - 2;
  const fits = () => {
    const last = list.lastElementChild;
    const body = last?.matches('.msg.assistant') ? last.querySelector('.body') : null;
    const end = body?.lastElementChild;
    const suggestions = document.getElementById('prompt-suggestions');
    return chatPlace({
      atEnd: atEnd(),
      finished: Boolean(body && last.querySelector('.msg-actions')),
      blocked: Boolean(list.querySelector('.live-permission, #queued-msg') || main.querySelector('.bunny-working, .folder-confirm') || (suggestions && !suggestions.hidden) || (end && end.scrollWidth > end.clientWidth)),
      gap: body ? anchor.parentElement.querySelector('.composer').getBoundingClientRect().top - (end ?? body).getBoundingClientRect().bottom : 0,
      windowHeight: window.innerHeight,
    });
  };
  const hide = () => { clearTimeout(endTimer); endTimer = 0; if (!anchor.classList.contains('is-away')) anchor.classList.add('is-away'); }; // set once: writing it again would wake the observer every frame
  const place = () => {
    waiting = 0;
    if (document.hidden) return;
    const chat = !main.classList.contains('is-empty');
    if (chat !== inChat) { inChat = chat; anchor.classList.toggle('in-chat', chat); anchor.classList.remove('is-away'); if (chat) hide(); bunny?.measure(); }
    const error = document.getElementById('error')?.textContent ?? '';
    if (error && error !== lastError) bunny?.worry();
    lastError = error;
    if (!chat) return;
    if (!fits()) { hide(); return; }
    if (!anchor.classList.contains('is-away') || endTimer) return;
    endTimer = setTimeout(() => { endTimer = 0; if (!fits()) return; anchor.classList.remove('is-away'); bunny?.measure(); bunny?.replyDone(); }, 300);
  };
  const later = () => { if (!waiting && !document.hidden) waiting = requestAnimationFrame(place); };

  thread.addEventListener('scroll', () => { if (inChat && !atEnd()) hide(); else later(); }, { passive: true }); // hidden in the same frame as the first scroll step
  window.addEventListener('resize', later);
  new MutationObserver(later).observe(main, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  new MutationObserver(() => { build(); later(); }).observe(root, { attributes: true, attributeFilter: ['data-motion', 'data-bunny'] });
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', build);
  document.addEventListener('visibilitychange', () => { build(); later(); }); // a hidden window: no figure at work, no timers
  build();
  later();
}
