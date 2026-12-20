import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { searchWeb, resetWebSearch } from '../src/server/webSearch.js';

// E5 (live-test audit): a search page that parses to zero hits but is not a real "no results" page is "could not be read", never "No results.". Stubbed fetches only.
beforeEach(() => resetWebSearch());
const html = (text, status = 200) => new Response(text, { status });
const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } });
const world = (answers) => { const calls = []; return { calls, fetchImpl: async (url) => { const host = new URL(String(url)).host; calls.push(host); return answers[host]; } }; };
const DDG_CHANGED = `<html><head><title>DuckDuckGo</title></head><body>${'<div class="new-layout-item">x</div>'.repeat(60)}</body></html>`;
const BING_CHANGED = `<html><head><title>Bing</title></head><body>${'<section class="fresh-card">x</section>'.repeat(60)}</body></html>`;
const BING_OK = '<ol><li class="b_algo"><h2><a href="https://example.com/carrots">Carrots</a></h2><p>How to grow carrots</p></li></ol>';

test('DuckDuckGo changed its layout: the reason says the page could not be read, and Bing is tried', async () => {
  const w = world({ 'html.duckduckgo.com': html(DDG_CHANGED), 'www.bing.com': html(BING_OK) });
  const out = await searchWeb('carrots', { fetchImpl: w.fetchImpl });
  assert.match(out, /^\(via Bing\)/);
  assert.deepEqual(w.calls, ['html.duckduckgo.com', 'www.bing.com']);
});

test('both pages changed: an error that says so (twice), never "No results."', async () => {
  const w = world({ 'html.duckduckgo.com': html(DDG_CHANGED), 'www.bing.com': html(BING_CHANGED), 'en.wikipedia.org': json({ query: { search: [] } }) });
  const out = await searchWeb('carrots', { fetchImpl: w.fetchImpl }).then((t) => `RESULT:${t}`, (e) => e.message);
  assert.match(out, /DuckDuckGo's search page could not be read \(layout changed\?\)/);
  assert.match(out, /Bing's search page could not be read \(layout changed\?\)/);
  assert.doesNotMatch(out, /^RESULT:No results/);
});

test('a real "no results" page from each provider is still "No results."', async () => {
  const w = world({ 'html.duckduckgo.com': html('<div class="no-results">No  results.</div>'), 'www.bing.com': html('<li class="b_no">There are no results for carrots</li>'), 'en.wikipedia.org': json({ query: { search: [] } }) });
  assert.equal(await searchWeb('carrots', { fetchImpl: w.fetchImpl }), 'No results.');
});

test('one provider unreadable and another truly empty is an error, not "No results."', async () => {
  const w = world({ 'html.duckduckgo.com': html(DDG_CHANGED), 'www.bing.com': html('<li class="b_no">There are no results for carrots</li>'), 'en.wikipedia.org': json({ query: { search: [] } }) });
  const out = await searchWeb('carrots', { fetchImpl: w.fetchImpl }).then((t) => `RESULT:${t}`, (e) => e.message);
  assert.doesNotMatch(out, /^RESULT:No results/);
  assert.match(out, /could not be read/);
});
