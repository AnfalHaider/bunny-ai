import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readUrl, pageProblem } from '../src/server/pluginImport.js';

// E6 (live-test audit): read_url says where it ended up and flags sign-in, consent and empty pages. Stubbed fetches only: no network.
const LONG = 'A real article with plenty of readable words in it. '.repeat(12);
const page = (body, url) => async () => ({ ok: true, url, text: async () => `<html><body><p>${body}</p></body></html>` });

test('a redirect: the result starts with the final address', async () => {
  const out = await readUrl('https://short.example/x', { fetchImpl: page(LONG, 'https://long.example/article/42') });
  assert.match(out, /^Address: https:\/\/long\.example\/article\/42\n/);
  assert.match(out, /A real article/);
});

test('no redirect, an ordinary page: plain text, no address line, no note', async () => {
  const out = await readUrl('https://example.com/a', { fetchImpl: page(LONG, 'https://example.com/a') });
  assert.doesNotMatch(out, /^(Address|Note):/);
  assert.match(out, /^A real article/);
});

test('a sign-in redirect is flagged, with the final address and what to do', async () => {
  const out = await readUrl('https://www.instagram.com/p/abc', { fetchImpl: page('Log in to continue. Password. Forgot password? Create an account.', 'https://www.instagram.com/accounts/login/?next=/p/abc') });
  assert.match(out, /^Address: https:\/\/www\.instagram\.com\/accounts\/login/);
  assert.match(out, /Note: This looks like a sign-in page/);
  assert.match(out, /browser_open/);
});

test('a consent page is flagged', async () => {
  const out = await readUrl('https://www.google.com/search?q=x', { fetchImpl: page('Before you continue to Google. We use cookies and data to deliver and maintain services. Accept all, Reject all.', 'https://consent.google.com/m?continue=https://www.google.com/search') });
  assert.match(out, /Note: This looks like a cookie or consent page/);
});

test('an almost empty HTML shell is flagged; a short plain-text file is not', async () => {
  const shell = await readUrl('https://app.example/', { fetchImpl: page('Loading', 'https://app.example/') });
  assert.match(shell, /Note: The page has almost no readable text/);
  const txt = await readUrl('https://example.com/notes.txt', { fetchImpl: async () => ({ ok: true, url: 'https://example.com/notes.txt', text: async () => 'Short plain text file.' }) });
  assert.equal(txt, 'Short plain text file.');
});

test('pageProblem: the judgement on its own', () => {
  assert.match(pageProblem('https://x.example/login', LONG), /sign-in/);
  assert.equal(pageProblem('https://x.example/blog/post', LONG), '');
});
