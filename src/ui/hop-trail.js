// CH5 to CH8 (the drawing's hop trail): a plan of N steps is a row of arcs with dots; the bunny sits on the step Bunny is on. Done arcs are drawn solid, the rest dotted.
// Pure drawing: `hopTrail(tasks)` returns an element (or null for a plan of fewer than two steps). Nothing here reads or sends anything.
const NS = 'http://www.w3.org/2000/svg';
const STEP = 46;

const svgEl = (name, attrs = {}) => {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

/** Which step is current: the first one not done (1-based); the last one when all are done. */
export function currentStep(tasks) {
  const at = tasks.findIndex((t) => !t.done);
  return at === -1 ? tasks.length : at + 1;
}

/**
 * @param {Array<{ text: string, done?: boolean }>} tasks
 * @param {{ still?: boolean }} [opts] still: the reply is over, so the bunny rests
 */
export function hopTrail(tasks, { still = false } = {}) {
  const of = tasks.length;
  if (of < 2) return null;
  const n = currentStep(tasks);
  const width = of * STEP + 24;
  const svg = svgEl('svg', { class: 'tr', viewBox: `0 0 ${width} 56`, width, role: 'img', 'aria-label': `Step ${n} of ${of}` });
  for (let i = 0; i < of; i += 1) {
    const x = 12 + i * STEP;
    svg.append(svgEl('path', { class: i < n - 1 ? 'done' : 'next', d: `M${x} 46Q${x + STEP / 2} 8 ${x + STEP} 46` }));
  }
  for (let i = 0; i <= of; i += 1) svg.append(svgEl('circle', { class: `dot${i < n ? '' : ' n'}`, cx: 12 + i * STEP, cy: 47, r: 4 }));
  const bunny = svgEl('svg', { x: (n - 1) * STEP + 12 - 15, y: 9, width: 30, height: 36, viewBox: '0 0 24 29' });
  const g = svgEl('g', { class: 'bun' });
  g.append(svgEl('ellipse', { cx: 8.5, cy: 6, rx: 2.2, ry: 5.5, transform: 'rotate(-12 8.5 6)' }), svgEl('ellipse', { cx: 15.5, cy: 6, rx: 2.2, ry: 5.5, transform: 'rotate(12 15.5 6)' }),
    svgEl('circle', { cx: 12, cy: 18, r: 7 }));
  bunny.append(g);
  svg.append(bunny);
  const wrap = document.createElement('div');
  wrap.className = `hop${still ? ' still' : ''}`;
  const label = document.createElement('p');
  label.className = 'hop-label';
  label.textContent = `Step ${n} of ${of}${still ? '' : `: ${tasks[n - 1].text}`}`;
  wrap.append(svg, label);
  return wrap;
}
