// "Sources read" lists pages that were read: not a failed or refused open, and not Bunny AI's own address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterTool } from '../src/server/harness/afterTool.js';
import { sourcesLine, researchGate } from '../src/server/harness/research.js';
import { emptyState } from '../src/server/harness/index.js';
import { declinedText, toolErrorText } from '../src/server/chat.js';
import { browserResultText } from '../src/server/browserTools.js';

const ctx = () => ({ state: emptyState(), typed: [], ownPort: 7700, root: null });
const listed = (name, url, result) => { const c = ctx(); afterTool(c, name, { url }, result); return sourcesLine(c); };
const page = (url) => browserResultText({ page: { url, title: 'T', text: 'words', elements: [] } });

test('a page that was opened or fetched is listed', () => {
  assert.equal(listed('browser_open', 'https://site.example/a', page('https://site.example/a')), 'Sources read: 1 (https://site.example/a)');
  assert.equal(listed('browser_open', 'localhost:5173', page('http://localhost:5173/')), 'Sources read: 1 (http://localhost:5173/)');
  assert.match(listed('read_url', 'https://site.example/b', 'Title\n\nThe page text.'), /site\.example\/b/);
});

test('an open that failed, was refused or gave no page is not', () => {
  const url = 'https://site.example/a';
  for (const result of [
    'The browser action failed: Could not load the page.',
    'The browser action failed: That address is Bunny AI itself, which the browser panel does not open. Nothing was opened.',
    'The browser panel did not answer.',
    'Opened https://site.example/a in the browser panel. Reading and clicking pages needs the desktop app; use read_url to read it.',
    'The page moved again, so nothing was done. Read the page again before going on.',
    declinedText('Open the page'),
    'Blocked by your permission rule never site.example. Do not try this again.',
    'Plan mode is read-only, so browser_open was not run. Propose what you would do.',
  ]) assert.equal(listed('browser_open', url, result), '', result);
  assert.equal(listed('read_url', url, toolErrorText('fetch failed')), '');
});

test('Bunny AI\'s own address is never listed, another port on this PC is', () => {
  for (const url of ['http://127.0.0.1:7700/api/artifacts/x/raw', 'http://localhost:7700/', 'http://[::1]:7700/a', '127.0.0.1:7700']) assert.equal(listed('read_url', url, 'text'), '', url);
  assert.match(listed('read_url', 'http://127.0.0.1:5173/', 'text'), /5173/);
});

// The research rule waits for an ATTEMPT at each address the person gave, whatever came back; the list still holds only pages read.
const asked = (url, extra = {}) => ({ ...ctx(), typed: [`please read ${url} and then look around`], ...extra });
const search = (c) => researchGate(c, 'web_search', { query: 'allotment beans' });

test('a given address that was tried lets the search go on: dead, 404, private, declined, and Bunny AI\'s own', () => {
  for (const [url, result] of [
    ['https://dead.example/a', toolErrorText('fetch failed')],
    ['https://site.example/gone', toolErrorText('Could not read the page (404)')],
    ['https://site.example/slow', toolErrorText('The page took too long')],
    ['http://10.0.0.5/', toolErrorText('That address is on a private network')],
    ['https://site.example/b', declinedText('Open the page')],
    ['http://127.0.0.1:7700/api/artifacts/x/raw', 'text'],
  ]) {
    const c = asked(url);
    assert.ok(search(c)?.error, `not tried yet, the search waits: ${url}`);
    afterTool(c, 'read_url', { url }, result);
    assert.equal(search(c), null, result);
    assert.equal(sourcesLine(c), '', 'nothing was read');
    assert.equal(c.state.g?.names.size ?? 0, 0, 'no name is taken from a failed attempt');
    assert.equal(c.state.g?.links.size ?? 0, 0, 'no link is taken from a failed attempt');
  }
});

test('an address given without being tried still holds the search back, also after another one was tried', () => {
  const c = asked('https://one.example/ and https://two.example/');
  afterTool(c, 'read_url', { url: 'https://one.example/' }, toolErrorText('fetch failed'));
  assert.match(search(c).error, /two\.example/);
  afterTool(c, 'browser_open', { url: 'two.example' }, 'The browser panel did not answer.');
  assert.equal(search(c), null, 'typed without http:// by the model, it still counts');
});
