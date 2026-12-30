/**
 * A small, safe Markdown renderer.
 *
 * Everything is escaped before any tag is produced, so a reply containing HTML
 * shows that HTML as text instead of running it. Only the tags this file builds
 * ever reach the DOM. It covers what model replies actually use: headings,
 * paragraphs, lists, quotes, rules, fenced code, inline code, bold, italic,
 * strikethrough and links.
 */

import { highlight } from './highlight.js';
import { takeFormulas, drawFormula, watchWidth, MAX_FORMULAS } from './formulas.js';
import { t, fill } from './i18n.js';

/** The interface language, set on the page by applyLanguage. */
const word = (key, vars) => fill(t(key, document.documentElement.lang || 'en'), vars);

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Only these schemes are turned into links; anything else stays text. */
function safeHref(raw) {
  const href = String(raw ?? '').trim();
  if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) return href;
  return null;
}

/** Inline formatting, applied to already-escaped text. */
// SEARCH-PC SP-3: an answer that quotes file text from this PC loads nothing by itself: a picture shows as its address, and a link shows its full address beside it
let noAutoLoad = false;
let noRemoteImages = false; // F4: a picture from the web shows its description and is never put in the page (export to PDF)
let formulas = 0; // drawn so far in this answer

/** A formula's MathML, or its source in the inline-code look. */
function formula(tex, display) {
  const drawn = formulas < MAX_FORMULAS ? drawFormula(tex, display) : null;
  if (!drawn) return `<code>${escapeHtml(tex)}</code>`;
  formulas += 1;
  // in the line it is kept inside its own box: nothing in it can paint over the words or an address beside it
  return display ? drawn : `<span class="formula" style="display:inline-block;max-width:100%;overflow:clip">${drawn}</span>`;
}

function inline(text) {
  const held = [];
  const source = String(text).replace(/[\u0000-\u0002]/g, '');
  let out = escapeHtml(takeFormulas(source, (f) => { held.push(f); return `\u0002${held.length - 1}\u0002`; }).replace(/\n/g, ' '));

  // In code, an address or a description a formula is never drawn: it goes back to the characters the model wrote.
  const asWritten = (s) => s.replace(/\u0002(\d+)\u0002/g, (_, index) => escapeHtml(held[Number(index)].raw));

  // Code first, so ** or _ inside a code span is left alone. The placeholder
  // keeps the span out of the bold/italic passes below.
  const codes = [];
  out = out.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(asWritten(code));
    return `\u0000${codes.length - 1}\u0000`;
  });

  // Images: https addresses, or a picture a model returned inline (data:image/...;base64).
  // Held as placeholders so the bold/italic passes cannot touch the address.
  const images = [];
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (whole, altHeld, srcHeld) => {
    const [alt, src] = [asWritten(altHeld), asWritten(srcHeld)];
    const ok = /^https:\/\//i.test(src) || /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(src);
    if (!ok) return whole;
    if (noAutoLoad) return `${alt} (${src})`;
    if (noRemoteImages && !/^data:/i.test(src)) return alt || 'picture';
    images.push(`<img class="md-image" src="${src}" alt="${alt}" loading="lazy" />`);
    return `\u0001${images.length - 1}\u0001`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label, href) => {
    const safe = safeHref(asWritten(href));
    if (!safe) return whole;
    return `<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener">${label}</a>${noAutoLoad ? ` <span class="md-address">(${escapeHtml(safe)})</span>` : ''}`;
  });

  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  out = out.replace(/\u0000(\d+)\u0000/g, (_, index) => `<code>${codes[Number(index)]}</code>`);
  out = out.replace(/\u0001(\d+)\u0001/g, (_, index) => images[Number(index)]);
  // a display formula inside a sentence, a list or a cell is drawn in the line; one on its own line is a block (below)
  out = out.replace(/\u0002(\d+)\u0002/g, (_, index) => held[Number(index)].plain ?? formula(held[Number(index)].tex, false));
  return out;
}

/** Code longer than this many lines is folded in a reply until the person opens it. */
export const FOLD_LINES = 15;

function codeBlock(language, code, { fold = false } = {}) {
  const pre = document.createElement('pre');
  pre.className = 'code';
  const lineCount = code ? code.split('\n').length : 0;
  const bar = document.createElement('div');
  bar.className = 'code-bar';
  const label = document.createElement('span');
  label.className = 'code-lang';
  label.textContent = language || 'text';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'code-copy';
  copy.dataset.copy = '1';
  copy.textContent = word('code.copy');
  copy.setAttribute('aria-label', `Copy ${language || 'code'} block`);
  bar.append(label);
  const body = document.createElement('code');
  body.append(highlight(code, language));
  if (language) body.className = `language-${language}`;
  pre.append(bar, body);
  if (fold && lineCount > FOLD_LINES) {
    // Long code starts folded: a few lines, a fade, and a button to see it all.
    pre.classList.add('is-foldable', 'is-folded');
    pre.dataset.lines = String(lineCount);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'code-fold';
    toggle.dataset.fold = '1';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = word('code.showAll', { n: lineCount });
    const foot = document.createElement('div');
    foot.className = 'code-foot';
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.className = 'code-keep';
    keep.dataset.toArtifact = '1';
    keep.textContent = word(/^(html|htm|svg)$/i.test(language) ? 'code.openArtifact' : 'code.saveArtifact');
    foot.append(toggle, keep);
    const top = toggle.cloneNode(true);
    top.className = 'code-fold code-fold-top';
    top.textContent = word('code.expand');
    bar.append(top);
    pre.append(foot);
  }
  bar.append(copy);
  return pre;
}

/**
 * @param {string} markdown
 * @returns {DocumentFragment}
 */
export function renderMarkdown(markdown, options = {}) {
  const before = [noAutoLoad, noRemoteImages, formulas];
  formulas = 0;
  noAutoLoad = options.noAutoLoad === true;
  noRemoteImages = options.noRemoteImages === true;
  try { return renderMarkdownBody(markdown, options); } finally { [noAutoLoad, noRemoteImages, formulas] = before; }
}

function renderMarkdownBody(markdown, { foldCode = false } = {}) {
  const frag = document.createDocumentFragment();
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');

  let paragraph = [];
  const flush = () => {
    if (!paragraph.length) return;
    const p = document.createElement('p');
    p.innerHTML = inline(paragraph.join('\n'));
    frag.append(p);
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Fenced code
    const fence = line.match(/^\s*```(\S*)\s*$/);
    if (fence) {
      flush();
      const language = fence[1] ?? '';
      const code = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      frag.append(codeBlock(language, code.join('\n'), { fold: foldCode }));
      continue;
    }

    if (!line.trim()) { flush(); continue; }

    // A formula on its own: $$…$$ or \[…\] on one line, or over several lines up to the closing mark.
    const opened = /^\s*(\$\$|\\\[)/.exec(line)?.[1];
    if (opened) {
      const close = opened === '$$' ? '$$' : '\\]';
      let end = i;
      let tex = line.trim().slice(2);
      while (!tex.trimEnd().endsWith(close) && end + 1 < lines.length && lines[end + 1].trim()) { end += 1; tex += `\n${lines[end]}`; }
      tex = tex.trimEnd();
      if (tex.endsWith(close) && tex.slice(0, -2).trim() && !tex.slice(0, -2).includes(close)) {
        flush();
        const box = document.createElement('div');
        box.className = 'formula-block';
        box.style.overflow = 'auto';
        box.innerHTML = formula(tex.slice(0, -2).trim(), true);
        frag.append(box);
        watchWidth(box);
        i = end;
        continue;
      }
    }

    // Table: a row of cells, then a |---|---| line, then more rows.
    const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (/^\s*\|?.*\|.*$/.test(line) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
      const table = document.createElement('table');
      table.className = 'md-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      head.forEach((c, k) => {
        const th = document.createElement('th');
        th.innerHTML = inline(c);
        if (align[k]) th.style.textAlign = align[k];
        hr.append(th);
      });
      thead.append(hr);
      const tbody = document.createElement('tbody');
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const tr = document.createElement('tr');
        cells(lines[i]).slice(0, head.length).forEach((c, k) => {
          const td = document.createElement('td');
          td.innerHTML = inline(c);
          if (align[k]) td.style.textAlign = align[k];
          tr.append(td);
        });
        tbody.append(tr);
        i += 1;
      }
      i -= 1;
      table.append(thead, tbody);
      const wrap = document.createElement('div');
      wrap.className = 'md-table-wrap';
      wrap.append(table);
      frag.append(wrap);
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flush();
      const el = document.createElement(`h${Math.min(6, heading[1].length + 2)}`);
      el.innerHTML = inline(heading[2]);
      frag.append(el);
      continue;
    }

    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flush();
      frag.append(document.createElement('hr'));
      continue;
    }

    if (/^\s*>/.test(line)) {
      flush();
      const quote = document.createElement('blockquote');
      const inner = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      i -= 1;
      quote.innerHTML = inline(inner.join(' '));
      frag.append(quote);
      continue;
    }

    const listItem = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (listItem) {
      flush();
      const ordered = /\d/.test(listItem[1]);
      const list = document.createElement(ordered ? 'ol' : 'ul');
      while (i < lines.length) {
        const next = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
        if (!next) break;
        const li = document.createElement('li');
        li.innerHTML = inline(next[2]);
        list.append(li);
        i += 1;
      }
      i -= 1;
      frag.append(list);
      continue;
    }

    paragraph.push(line.trim());
  }

  flush();
  return frag;
}
