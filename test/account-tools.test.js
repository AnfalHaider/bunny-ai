// The GitHub and Google tools that no other test names. Stand-ins for both APIs, no account of this PC, and nothing leaves the test.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { githubClient, runGithubTool, GITHUB_TOOL_RISK } from '../src/server/github.js';
import { runGoogleTool, GOOGLE_TOOL_RISK } from '../src/server/google.js';

// no sign-in of this PC can be picked up: an empty folder for the GitHub CLI, and no token from the environment
const ghDir = mkdtempSync(join(tmpdir(), 'bunny-gh-'));
process.env.GH_CONFIG_DIR = ghDir;
delete process.env.GH_TOKEN;
delete process.env.GITHUB_TOKEN;
after(() => rmSync(ghDir, { recursive: true, force: true }));

// whatever goes past a stand-in (the real fetch, or any connection) is refused and noted; the last test fails on a note
const left = [];
globalThis.fetch = async (url) => { left.push(String(url)); throw new Error('this test reaches no real service'); };
net.Socket.prototype.connect = function connect() {
  left.push('a connection');
  process.nextTick(() => this.destroy(new Error('this test makes no connection')));
  return this;
};

/** Answers with `reply(url, init)` (undefined: not found) and records what was asked. */
function fake(reply) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null, auth: init.headers?.authorization });
    const data = reply(url, init);
    return data === undefined ? new Response('{"message":"Not Found"}', { status: 404 }) : new Response(JSON.stringify(data), { status: 200 });
  };
  return { calls, fetchImpl };
}
const github = (reply) => {
  const f = fake(reply);
  return { ...f, client: githubClient('t0', { fetchImpl: f.fetchImpl }) };
};
const b64 = (s) => Buffer.from(s).toString('base64url');

test('reading with these tools is free; updating an issue and adding an event are edits', () => {
  for (const name of ['github_search', 'github_pull_request', 'github_list_pull_requests', 'github_api_get']) assert.equal(GITHUB_TOOL_RISK[name], 'read', name);
  assert.equal(GITHUB_TOOL_RISK.github_update_issue, 'edit');
  assert.equal(GOOGLE_TOOL_RISK.gmail_read, 'read');
  assert.equal(GOOGLE_TOOL_RISK.calendar_create_event, 'edit');
});

test('github_search asks for the chosen kind and writes one line per result', async () => {
  const gh = github((url) => {
    if (url.includes('/search/repositories?')) return { items: [{ full_name: 'bunny/carrots', stargazers_count: 3, description: 'Crunchy' }] };
    if (url.includes('/search/issues?')) return { items: [{ repository_url: 'https://api.github.com/repos/bunny/carrots', number: 4, state: 'open', pull_request: {}, title: 'Peel' }] };
    if (url.includes('/search/code?')) return { items: [] };
    return undefined;
  });
  assert.equal(await runGithubTool(gh.client, 'github_search', { query: 'carrot peel' }), 'bunny/carrots ★3 — Crunchy');
  assert.match(gh.calls[0].url, /q=carrot%20peel$/);
  assert.equal(await runGithubTool(gh.client, 'github_search', { query: 'x', kind: 'issues' }), 'bunny/carrots#4 [open, PR] Peel');
  assert.equal(await runGithubTool(gh.client, 'github_search', { query: 'x', kind: 'code' }), 'Nothing found.');
});

test('github_list_pull_requests lists each with its branches; an unknown state means open', async () => {
  const gh = github(() => [{ number: 8, state: 'open', draft: true, title: 'Fix', head: { ref: 'fix-1' }, base: { ref: 'main' }, user: { login: 'a' } }]);
  assert.equal(await runGithubTool(gh.client, 'github_list_pull_requests', { repo: 'bunny/carrots', state: 'nonsense' }), '#8 [open, draft] Fix — fix-1 → main · a');
  assert.match(gh.calls[0].url, /\/repos\/bunny\/carrots\/pulls\?state=open&per_page=30$/);
});

test('github_pull_request gives the description, the checks and the changed files; without checks it says so', async () => {
  let checks = { check_runs: [{ name: 'unit', conclusion: 'success' }, { name: 'e2e', conclusion: 'failure' }] };
  const gh = github((url) => {
    if (url.endsWith('/pulls/8')) return { number: 8, state: 'open', title: 'Fix', head: { ref: 'fix-1', sha: 'abc' }, base: { ref: 'main' }, user: { login: 'a' }, additions: 2, deletions: 1, changed_files: 1, body: 'Please look' };
    if (url.includes('/pulls/8/files')) return [{ filename: 'a.js', status: 'modified', additions: 2, deletions: 1, patch: '@@ -1 +1,2 @@' }];
    if (url.includes('/commits/abc/check-runs')) return checks;
    return undefined;
  });
  const text = await runGithubTool(gh.client, 'github_pull_request', { repo: 'bunny/carrots', number: 8 });
  assert.match(text, /bunny\/carrots#8 \[open\] Fix/);
  assert.match(text, /fix-1 → main by a · \+2 −1 in 1 files · 1 of 2 checks passed; failed: e2e/);
  assert.match(text, /Please look/);
  assert.match(text, /--- a\.js \(modified, \+2 −1\)\n@@ -1 \+1,2 @@/);
  checks = undefined; // the checks answer is refused
  assert.match(await runGithubTool(gh.client, 'github_pull_request', { repo: 'bunny/carrots', number: 8 }), /· no checks/);
});

test('github_api_get reads a path of the API only, and cuts a long answer short', async () => {
  const gh = github((url) => (url.endsWith('/releases/latest') ? { tag_name: 'v1' } : { long: 'x'.repeat(20_000) }));
  assert.match(await runGithubTool(gh.client, 'github_api_get', { path: '/repos/bunny/carrots/releases/latest' }), /"tag_name": "v1"/);
  assert.equal(gh.calls[0].method, 'GET');
  assert.match(await runGithubTool(gh.client, 'github_api_get', { path: '/long' }), /… \(cut short\)$/);
  await assert.rejects(runGithubTool(gh.client, 'github_api_get', { path: 'https://example.com/' }), /Only the GitHub API/);
  assert.equal(gh.calls.length, 2, 'the other address was never asked');
});

test('github_update_issue sends only what was given', async () => {
  const gh = github(() => ({ number: 4, state: 'closed', html_url: 'https://github.com/bunny/carrots/issues/4' }));
  assert.equal(await runGithubTool(gh.client, 'github_update_issue', { repo: 'bunny/carrots', number: 4, state: 'closed' }), 'Updated bunny/carrots#4 (closed): https://github.com/bunny/carrots/issues/4');
  assert.equal(gh.calls[0].method, 'PATCH');
  assert.deepEqual(gh.calls[0].body, { state: 'closed' });
});

test('gmail_read gives the headers and the text, taking the HTML part apart when there is no plain one', async () => {
  const headers = [{ name: 'From', value: 'shop@example.com' }, { name: 'To', value: 'me@example.com' }, { name: 'Date', value: 'Mon' }, { name: 'Subject', value: 'Order 42' }];
  const g = fake((url) => (url.includes('/messages/m1?format=full')
    ? { payload: { headers, parts: [{ mimeType: 'text/plain', body: { data: b64('Your carrots shipped.') } }] } }
    : { payload: { headers, mimeType: 'text/html', body: { data: b64('<style>p{}</style><p>Two&nbsp;carrots</p>') } } }));
  const opts = { token: 't0', fetchImpl: g.fetchImpl };
  assert.equal(await runGoogleTool('gmail_read', { id: 'm1' }, opts), 'From: shop@example.com\nTo: me@example.com\nDate: Mon\nSubject: Order 42\n\nYour carrots shipped.');
  assert.match(await runGoogleTool('gmail_read', { id: 'm2' }, opts), /\n\nTwo carrots$/);
  assert.equal(g.calls[0].auth, 'Bearer t0');
});

test('calendar_create_event posts the event and says where it is', async () => {
  const g = fake(() => ({ summary: 'Tasting', start: { dateTime: '2026-11-20T15:00:00Z' }, htmlLink: 'https://calendar.example/e1' }));
  const said = await runGoogleTool('calendar_create_event', { title: 'Tasting', start: '2026-11-20T15:00:00Z', end: '2026-11-20T16:00:00Z', attendees: ['a@example.com'] }, { token: 't0', fetchImpl: g.fetchImpl });
  assert.equal(said, 'Added "Tasting" on 2026-11-20T15:00:00Z: https://calendar.example/e1');
  assert.equal(g.calls[0].method, 'POST');
  assert.deepEqual(g.calls[0].body, { summary: 'Tasting', description: '', start: { dateTime: '2026-11-20T15:00:00Z' }, end: { dateTime: '2026-11-20T16:00:00Z' }, attendees: [{ email: 'a@example.com' }] });
});

test('drive_search looks in names and text, keeps the bin out, and lists each file', async () => {
  const g = fake((url) => (url.includes('carrot') ? { files: [{ id: 'f1', name: 'Plan', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-11-20T10:00:00Z' }] } : { files: [] }));
  const opts = { token: 't0', fetchImpl: g.fetchImpl };
  assert.equal(await runGoogleTool('drive_search', { query: "carrot's" }, opts), '[f1] Plan (Google document) · 2026-11-20');
  assert.equal(new URL(g.calls[0].url).searchParams.get('q'), "(name contains 'carrot\\'s' or fullText contains 'carrot\\'s') and trashed = false");
  assert.equal(await runGoogleTool('drive_search', { query: 'none' }, opts), 'No files found.');
  assert.equal(GOOGLE_TOOL_RISK.drive_search, 'read');
});

test('nothing in this file tried to leave this PC', () => {
  assert.deepEqual(left, []);
});
