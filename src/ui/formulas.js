/**
 * Formulas in an answer, drawn as MathML by Temml (src/ui/vendor/temml). Only the MathML tags and attributes listed here reach the page;
 * a formula that is refused, unreadable or over a limit stays as the text the model wrote.
 */

export const MAX_CHARS = 2000;
export const MAX_FORMULAS = 200; // for one answer

const REFUSED = /\\(?:href|url|includegraphics|html\w*|write|input|def|edef|gdef|xdef|newcommand|renewcommand|providecommand|let|futurelet|global|definecolor|DeclareMathOperator|class|id|style|data)(?![a-zA-Z])/;

/**
 * \( \) and \[ \] on one line, and Pandoc's dollar rule: the opening sign is not followed by a space, the closing one has no space before it and no digit after it.
 * `hold` gets { tex, display, raw } for a formula, or { plain: '$' } for \$, and returns what goes in its place. Code and link addresses are skipped.
 */
export function takeFormulas(text, hold) {
  let out = '';
  let i = 0;
  const s = String(text);
  const skip = (end) => { out += s.slice(i, end); i = end; };
  const closingAt = (from, mark) => {
    for (let j = from; j < s.length; j += 1) {
      if (s.startsWith(mark, j)) return j;
      if (s[j] === '\\') { j += 1; continue; }
      if (s[j] === '\n' || s[j] === '`') return -1;
    }
    return -1;
  };
  while (i < s.length) {
    if (s[i] === '\\') {
      if (s[i + 1] === '$') { out += hold({ plain: '$', raw: '\\$' }); i += 2; continue; }
      const close = s[i + 1] === '(' ? '\\)' : s[i + 1] === '[' ? '\\]' : null;
      const end = close ? closingAt(i + 2, close) : -1;
      const tex = end > 0 ? s.slice(i + 2, end).trim() : '';
      if (tex) { out += hold({ tex, display: close === '\\]', raw: s.slice(i, end + 2) }); i = end + 2; } else skip(i + 2);
      continue;
    }
    if (s[i] === '`') { const end = s.indexOf('`', i + 1); skip(end < 0 ? i + 1 : end + 1); continue; }
    if (s.startsWith('](', i)) { const m = /^\]\([^)\s]+\)/.exec(s.slice(i)); skip(i + (m ? m[0].length : 2)); continue; }
    if (s[i] !== '$') { skip(i + 1); continue; }
    if (s[i + 1] === '$') {
      const end = closingAt(i + 2, '$$');
      if (end > i + 2) { out += hold({ tex: s.slice(i + 2, end).trim(), display: true, raw: s.slice(i, end + 2) }); i = end + 2; } else skip(i + 2);
      continue;
    }
    const end = /\S/.test(s[i + 1] ?? '') ? closingAt(i + 1, '$') : -1;
    if (end > 0 && /\S/.test(s[end - 1]) && !/[0-9$]/.test(s[end + 1] ?? '')) { out += hold({ tex: s.slice(i + 1, end), display: false, raw: s.slice(i, end + 1) }); i = end + 1; } else skip(i + 1);
  }
  return out;
}

const TAGS = new Set('math mrow mi mn mo ms mtext mspace msup msub msubsup mfrac msqrt mroot munder mover munderover mmultiscripts mprescripts none mtable mtr mtd mstyle mpadded mphantom menclose'.split(' '));
const ATTRS = new Set(('display class style form stretchy lspace rspace movablelimits width height depth voffset fence separator displaystyle accent accentunder notation scriptlevel symmetric largeop minsize maxsize '
  + 'mathvariant mathcolor mathbackground mathsize linethickness columnalign rowalign columnspan rowspan').split(' '));
const STYLES = /^(?:padding|margin|border)(?:-[a-z]+)*$|^(?:width|height|max-size|color|background-color|text-align|display|vertical-align|math-depth|level|strict)$|^font(?:-[a-z]+)?$/;

// the classes Temml's stylesheet names; any other class would put a part of the page's own look on a formula
const TEMML_CLASS = /^(?:tml-[a-z0-9-]*|(?:chr|wbk|ff|longdiv|phasor)-[a-z-]+|actuarial|circle-pad|downstrike|upstrike|sout|mathcal|mathscr|menclose|special-fraction|textcircle)$/;

const styleIsPlain = (value) => !/url|expression|image|\\|@/i.test(value)
  && value.split(';').every((d) => {
    if (!d.trim()) return true;
    const at = d.indexOf(':');
    const name = d.slice(0, at).trim();
    return at > 0 && STYLES.test(name) && (!SIZED_STYLES.test(name) || sizeIsSmall(d.slice(at + 1).trim()));
  });

// Temml writes whatever size or space the formula asks for; a formula may not push far out of its place or take the screen.
const EMS = { '': 1, em: 1, ex: 0.5, pt: 0.1, px: 1 / 16, '%': 0.01 };
const SIZED_ATTRS = /^(?:width|height|depth|voffset|lspace|rspace|minsize|maxsize|mathsize|linethickness)$/;
const SIZED_STYLES = /^(?:margin|padding|border|width|height|max-size|font-size|vertical-align)/;
const sizeIsSmall = (value) => value.split(/\s+/).every((word) => {
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))([a-z%]*)$/i.exec(word);
  if (!m) return !/^[+-]?\.?\d|[()]/.test(word); // a word, never a function such as calc()
  const size = Number(m[1]) * (EMS[m[2]] ?? Infinity);
  return size >= -1 && size <= 20;
});

/** The same markup back if every tag and attribute in it is listed above and it is one whole <math>; otherwise null. */
export function cleanMathML(markup) {
  const token = /<(\/?)([a-z]+)((?:\s+[a-z-]+="[^"<>]*")*)\s*(\/?)>|[^<>]+/gy;
  const open = [];
  let out = '';
  let roots = 0;
  let at = 0;
  for (let m = token.exec(markup); m; m = token.exec(markup)) {
    at = token.lastIndex;
    const [whole, closing, tag, attrs, selfClosing] = m;
    if (!tag) { if (!open.length) return null; out += whole; continue; }
    if (!TAGS.has(tag)) return null;
    if (closing) { if (attrs || open.pop() !== tag) return null; out += `</${tag}>`; continue; }
    if (!open.length) { if (tag !== 'math' || roots) return null; roots += 1; }
    for (const [, name, value] of attrs.matchAll(/([a-z-]+)="([^"]*)"/g)) {
      if (!ATTRS.has(name) || value.includes('&') || (name === 'class' && !value.split(/\s+/).every((c) => !c || TEMML_CLASS.test(c))) || (name === 'style' && !styleIsPlain(value)) || (SIZED_ATTRS.test(name) && !sizeIsSmall(value))) return null;
    }
    out += `<${tag}${attrs}>`;
    if (selfClosing) out += `</${tag}>`; else open.push(tag);
  }
  return roots === 1 && !open.length && at === markup.length ? out : null;
}

/** The formula as safe MathML, or null when it is to stay as text. */
export function drawFormula(tex, display, engine = globalThis.temml) {
  if (!engine || !tex || tex.length > MAX_CHARS || REFUSED.test(tex)) return null;
  try {
    return cleanMathML(engine.renderToString(tex, { displayMode: display, throwOnError: true, trust: false, maxExpand: 200, output: 'mathml' }));
  } catch {
    return null;
  }
}

/** A formula on its own line that is wider than its box fades out at the right edge. */
let widths = null;
export function watchWidth(box) {
  if (typeof ResizeObserver !== 'function') return;
  widths ??= new ResizeObserver((entries) => { for (const e of entries) e.target.classList.toggle('is-wide', e.target.scrollWidth > e.target.clientWidth); });
  widths.observe(box);
}
