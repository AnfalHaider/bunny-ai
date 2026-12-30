// Formulas in an answer: the vendored Temml files, the dollar rule, the limits, and the MathML allow-list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';
import { takeFormulas, drawFormula, cleanMathML, MAX_CHARS, MAX_FORMULAS } from '../src/ui/formulas.js';

const root = new URL('../', import.meta.url);
const read = async (f) => readFile(new URL(f, root));
const text = async (f) => (await read(f)).toString('utf8').replace(/\r/g, '');
const context = createContext({});
runInContext(await text('src/ui/vendor/temml/temml.js'), context);
const engine = context.temml;
const found = (s) => { const out = []; takeFormulas(s, (f) => { out.push(f); return ''; }); return out.filter((f) => f.tex !== undefined).map((f) => f.tex); };

test('the vendored files are the ones written down, and the font that may not ship is in no file', async () => {
  const source = JSON.parse(await text('src/ui/vendor/temml/SOURCE.json'));
  assert.equal(source.version, '0.14.1');
  for (const [file, { sha256 }] of Object.entries(source.files)) assert.equal(createHash('sha256').update(await read(`src/ui/vendor/temml/${file}`)).digest('hex'), sha256, file);
  const all = await readdir(new URL('src/', root), { recursive: true });
  assert.deepEqual(all.filter((f) => /temml.*\.(woff2?|ttf|otf)$/i.test(f)), []);
  const css = (await text('src/ui/vendor/temml/Temml-Local.css')).replace(/\/\*[\s\S]*?\*\//g, ''); // the upstream comments mention the font
  assert.doesNotMatch(css, /@font-face|woff|font-family:\s*["']?Temml/);
  assert.match(await text('src/ui/index.html'), /vendor\/temml\/Temml-Local\.css[\s\S]*vendor\/temml\/temml\.js[\s\S]*chat\.js/);
  assert.match(await text('.gitattributes'), /^src\/ui\/vendor\/\*\* -text$/m);
});

test('dollar signs: a price is not a formula, code is left alone', () => {
  assert.deepEqual(found('$x$'), ['x']);
  assert.deepEqual(found('so $b^2 - 4ac = 1$ and $x = 2$.'), ['b^2 - 4ac = 1', 'x = 2']);
  assert.deepEqual(found('A coffee costs $5 and a cake $10.'), []);
  assert.deepEqual(found('$5-$10'), []);
  assert.deepEqual(found('$ x$ and $x $'), []);
  assert.deepEqual(found('a \\$x\\$ b'), []);
  assert.deepEqual(found('`$x$` and [a](https://e.invalid/?q=$b$)'), []);
  assert.deepEqual(found('pay $5 for `a$` now'), []);
  assert.deepEqual(found('$x\ny$'), []);
  assert.deepEqual(found('$f[x](t)$'), ['f[x](t)']);
  assert.deepEqual(found('then $$x+1$$ here'), ['x+1']);
});

test('\\( \\) and \\[ \\] are formulas too, not in code or addresses', () => {
  assert.deepEqual(found('so \\(x^2\\) and \\[y+1\\] here'), ['x^2', 'y+1']);
  assert.deepEqual(found('a row \\(\\begin{matrix} a \\\\ b \\end{matrix}\\) ok'), ['\\begin{matrix} a \\\\ b \\end{matrix}']);
  assert.deepEqual(found('`\\(x\\)` and [a](https://e.invalid/\\(b\\))'), []);
  assert.deepEqual(found('\\(x\ny\\) and \\( \\) and an open \\[ alone'), []);
});

test('ten ordinary formulas are drawn', () => {
  const TEN = ['x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', '\\sum_{i=1}^{n} i^2', '\\int_0^\\infty e^{-x}\\,dx', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}',
    '\\begin{cases} x & x>0 \\\\ -x & x \\le 0 \\end{cases}', '\\lim_{x\\to 0}\\frac{\\sin x}{x}', '\\mathscr{L}\\{f\'(x)\\} \\binom{n}{k}', '\\overline{AB} + \\vec{v} + \\cancel{x} + \\boxed{y}', 'E = mc^2 \\text{ when } a < b'];
  for (const tex of TEN) for (const display of [true, false]) {
    const out = drawFormula(tex, display, engine);
    assert.match(out ?? '', /^<math[\s\S]*<\/math>$/, tex);
  }
});

test('commands that link, load, write or define are refused, and so are the too long and the unreadable', () => {
  for (const tex of ['\\href{https://e.invalid}{x}', '\\url{https://e.invalid}', '\\includegraphics{a.png}', '\\htmlClass{a}{x}', '\\htmlData{a=1}{x}', '\\write{x}', '\\input{x}', '\\def\\a{\\a\\a}\\a',
    '\\newcommand{\\a}{x}', '\\gdef\\a{x}', '\\let\\a=b', '\\global\\def\\a{x}', '\\class{a}{x}', '\\id{a}{x}', '\\style{color:red}{x}', '\\frac{1}{']) assert.equal(drawFormula(tex, false, engine), null, tex);
  assert.notEqual(drawFormula('x'.repeat(MAX_CHARS), false, engine), null);
  assert.equal(drawFormula('x'.repeat(MAX_CHARS + 1), false, engine), null);
  assert.equal(MAX_CHARS, 2000);
  assert.equal(MAX_FORMULAS, 200);
});

test('only plain MathML gets through', () => {
  assert.equal(cleanMathML('<math><mi>x</mi></math>'), '<math><mi>x</mi></math>');
  for (const bad of ['<math><a href="https://e.invalid"><mi>x</mi></a></math>', '<math><mi onclick="x()">x</mi></math>', '<math href="https://e.invalid"></math>', '<math><script></script></math>',
    '<math><mi style="background-image:url(https://e.invalid/a)">x</mi></math>', '<math><mi style="position:fixed">x</mi></math>', '<math><img src="a"></math>', '<mi>x</mi>', '<math><mi></math></mi>', '<math></math><math></math>', '<math><mi>x</mi>']) assert.equal(cleanMathML(bad), null, bad);
});

test('sizes and spacing are held to what an ordinary formula needs', () => {
  for (const tex of ['\\hspace{-100em}x', '\\kern-50em x', '\\mkern-999mu x', '\\rule{500em}{500em}', '\\rule[-9em]{1em}{1em}', '\\raisebox{-90em}{a}', '\\rule{100cm}{1em}']) assert.equal(drawFormula(tex, false, engine), null, tex);
  for (const tex of ['a\\!b\\qquad c', '\\Huge x', '\\raisebox{1ex}{a}', '\\rule{1em}{1em}', '\\xrightarrow{a long label above it}', '\\fcolorbox{red}{blue}{t}', '\\smash{y}']) assert.notEqual(drawFormula(tex, false, engine), null, tex);
});

async function renderer(t) {
  class El { constructor() { this.children = []; this.innerHTML = ''; this.style = {}; this.dataset = {}; } append(...c) { this.children.push(...c); } }
  globalThis.document = { documentElement: { lang: 'en' }, createElement: () => new El(), createDocumentFragment: () => new El() };
  globalThis.temml = engine;
  t.after(() => { delete globalThis.document; delete globalThis.temml; });
  const { renderMarkdown } = await import('../src/ui/markdown.js');
  return (md, options) => renderMarkdown(md, options).children.map((c) => `${c.className ?? ''}|${c.innerHTML}`).join('\n');
}

test('a formula is never written inside an address, a description or code, and stays in its own box', async (t) => {
  const html = await renderer(t);
  for (const noAutoLoad of [false, true]) {
    for (const md of ['![$\\boxed{x}$](https://e.invalid/a.png)', '[a\\](https://e.invalid/$\\phantom{x}$)', '![a\\](https://e.invalid/$x$.png)', '``$x$`']) {
      const out = html(md, { noAutoLoad });
      for (const [tag] of out.matchAll(/<(?:a|img)\b(?:"[^"]*"|[^">])*>/g)) assert.doesNotMatch(tag, /<math|<span/, md);
      assert.doesNotMatch(out, /="[^"]*<(?:math|span)/, md);
      assert.doesNotMatch(out, /<code>[^<]*<(?:math|span)|md-address">[^<]*<(?:math|span)/, md);
    }
  }
  assert.match(html('see [a\\](https://e.invalid/$x$)', { noAutoLoad: true }), /md-address">\(https:\/\/e\.invalid\/\$x\$\)/);
  assert.match(html('a $x$ b'), /a <span class="formula" style="display:inline-block;max-width:100%;overflow:clip"><math[^]*<\/math><\/span> b/);
});

test('the answer renderer draws formulas, counts them, and keeps the text of the ones it does not draw', async (t) => {
  const html = await renderer(t);
  assert.match(html('see $x^2$ here'), /see <span class="formula"[^]*<msup>[^]*here/);
  assert.match(html('$$\n\\frac{1}{2}\n$$'), /^formula-block\|<math display="block"[^]*<mfrac>/);
  assert.match(html('$$x+1$$'), /^formula-block\|<math display="block"/);
  assert.match(html('\\[\n\\frac{1}{2}\n\\]'), /^formula-block\|<math display="block"[^]*<mfrac>/);
  assert.match(html('text\n\\[x+1\\]'), /\nformula-block\|<math display="block"/);
  assert.match(html('the value \\(x^2\\) here'), /the value <span class="formula"[^]*<msup>/);
  assert.match(html('\\(\\href{https://e.invalid}{x}\\)'), /<code>\\href/);
  assert.doesNotMatch(html('$$x+1$\nstill text'), /formula-block/, 'one closing dollar does not close a block');
  assert.match(html('$$\\text{costs $2}$$'), /^formula-block/);
  assert.match(html('Try $\\frac{1}{$ next'), /Try <code>\\frac\{1}\{<\/code> next/);
  assert.equal(html('a \\$x\\$ for $5 and $10'), '|a $x$ for $5 and $10');
  const many = html(Array.from({ length: MAX_FORMULAS + 1 }, (_, i) => `$a_{${i}}$`).join(' '));
  assert.equal(many.match(/<math/g).length, MAX_FORMULAS);
  assert.match(many, /<code>a_\{200}<\/code>/);
  assert.match(html('$b$'), /<math/, 'the count starts again with each answer');
});

test('a value with a function in a size, an entity, or a class that is not Temml\'s keeps the formula as text', () => {
  for (const bad of ['<math><mspace width="calc(99999em)"></mspace></math>', '<math><mi style="margin-left:calc(99999em)">x</mi></math>', '<math><mi style="width:max(1em, 999em)">x</mi></math>',
    '<math><mi style="background-color:u&#114;l(x)">x</mi></math>', '<math><mi mathcolor="&amp;">x</mi></math>', '<math><mi class="sidebar">x</mi></math>', '<math><mi class="tml-ok sidebar">x</mi></math>']) assert.equal(cleanMathML(bad), null, bad);
  assert.notEqual(cleanMathML('<math><mi class="tml-ok tml-two" style="color:rgb(1,2,3)">x</mi></math>'), null);
});
