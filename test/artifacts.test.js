/**
 * Artifacts: a reply promoted to something that lives beside the chat.
 *
 * Versions are append-only and restore appends the old content back, so a
 * person can always walk forward again. Each behaviour is checked through the
 * API the panel uses.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { startApp, json, post, patch, del } from './helpers.js';

async function newArtifact(base, overrides = {}) {
  const res = await post(base, '/api/artifacts', {
    title: 'Landing page',
    kind: 'html',
    language: 'html',
    content: '<h1>Hello</h1>',
    ...overrides,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

test('an artifact is created with one version and a preview', async (t) => {
  const { base } = await startApp(t);
  const artifact = await newArtifact(base);
  assert.equal(artifact.title, 'Landing page');
  assert.equal(artifact.kind, 'html');
  assert.equal(artifact.versions.length, 1);
  assert.equal(artifact.versions[0].content, '<h1>Hello</h1>');

  const { body: listed } = await json(base, '/api/artifacts');
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, artifact.id);
  assert.match(listed[0].preview, /Hello/);
  assert.equal(listed[0].versionCount, 1);
});

test('an artifact needs a title and content', async (t) => {
  const { base } = await startApp(t);
  const noTitle = await post(base, '/api/artifacts', { title: ' ', content: 'x' });
  assert.equal(noTitle.status, 400);
  assert.equal(noTitle.body.code, 'artifact.titleRequired');

  const noContent = await post(base, '/api/artifacts', { title: 'Empty', content: '' });
  assert.equal(noContent.status, 400);
  assert.equal(noContent.body.code, 'artifact.contentRequired');
});

test('editing an artifact appends a version instead of overwriting the old one', async (t) => {
  const { base } = await startApp(t);
  const artifact = await newArtifact(base);

  const { status, body } = await patch(base, `/api/artifacts/${artifact.id}`, { content: '<h1>Hello again</h1>' });
  assert.equal(status, 200);
  assert.equal(body.versions.length, 2);
  assert.equal(body.versions[0].content, '<h1>Hello</h1>');
  assert.equal(body.versions[1].content, '<h1>Hello again</h1>');
});

test('restoring an older version brings its content back without deleting history', async (t) => {
  const { base } = await startApp(t);
  const artifact = await newArtifact(base);
  await patch(base, `/api/artifacts/${artifact.id}`, { content: 'second' });

  const { status, body } = await post(base, `/api/artifacts/${artifact.id}/restore`, { version: 0 });
  assert.equal(status, 200);
  assert.equal(body.versions.at(-1).content, '<h1>Hello</h1>');
  assert.equal(body.versions.length, 3);
  assert.equal(body.versions.at(-1).restoredFrom, 0);
});

test('restoring a version that does not exist is refused', async (t) => {
  const { base } = await startApp(t);
  const artifact = await newArtifact(base);
  const { status, body } = await post(base, `/api/artifacts/${artifact.id}/restore`, { version: 9 });
  assert.equal(status, 400);
  assert.equal(body.code, 'artifact.noVersion');
});

test('an artifact can be starred, renamed and deleted', async (t) => {
  const { base } = await startApp(t);
  const artifact = await newArtifact(base);

  const starred = await patch(base, `/api/artifacts/${artifact.id}`, { starred: true, title: 'Homepage' });
  assert.equal(starred.body.starred, true);
  assert.equal(starred.body.title, 'Homepage');

  const removed = await del(base, `/api/artifacts/${artifact.id}`);
  assert.equal(removed.body.ok, true);
  const { body: left } = await json(base, '/api/artifacts');
  assert.equal(left.length, 0);
});

test('artifacts are listed per conversation', async (t) => {
  const { base } = await startApp(t);
  const one = await post(base, '/api/sessions', { title: 'One' });
  const two = await post(base, '/api/sessions', { title: 'Two' });

  await newArtifact(base, { sessionId: one.body.id, title: 'From one' });
  await newArtifact(base, { sessionId: two.body.id, title: 'From two' });

  const { body: onlyOne } = await json(base, `/api/artifacts?sessionId=${one.body.id}`);
  assert.equal(onlyOne.length, 1);
  assert.equal(onlyOne[0].title, 'From one');

  const { body: all } = await json(base, '/api/artifacts');
  assert.equal(all.length, 2);
});

test('reading an artifact returns every version', async (t) => {
  const { base } = await startApp(t);
  const artifact = await newArtifact(base);
  await patch(base, `/api/artifacts/${artifact.id}`, { content: 'v2' });

  const { status, body } = await json(base, `/api/artifacts/${artifact.id}`);
  assert.equal(status, 200);
  assert.equal(body.versions.length, 2);
  assert.equal(body.versions[1].content, 'v2');
});

test('an unknown artifact is a 404', async (t) => {
  const { base } = await startApp(t);
  const { status } = await json(base, '/api/artifacts/00000000-0000-0000-0000-000000000000');
  assert.equal(status, 404);
});

// WB9 Rename: the person's own name is kept beside the content and wins over the heading and title
const listed = async (base) => (await json(base, '/api/artifacts')).body[0];

test('a given name wins over the heading and title, and the content is not touched', async (t) => {
  const { base } = await startApp(t);
  const made = await newArtifact(base, { kind: 'html', content: '<!doctype html><title>Page title</title><h1>Hello</h1>' });
  assert.equal((await listed(base)).name, 'Page title');

  const renamed = await patch(base, `/api/artifacts/${made.id}`, { givenName: '  Grocery run  ' });
  assert.equal(renamed.body.givenName, 'Grocery run');
  assert.equal(renamed.body.title, 'Landing page');
  assert.equal(renamed.body.versions.length, 1);
  assert.equal(renamed.body.versions[0].content, '<!doctype html><title>Page title</title><h1>Hello</h1>');
  assert.equal((await listed(base)).name, 'Grocery run');
  assert.equal((await listed(base)).givenName, 'Grocery run');
});

test('a new version and Restore keep the given name; an empty name goes back to the automatic one', async (t) => {
  const { base } = await startApp(t);
  const made = await newArtifact(base, { kind: 'markdown', content: '# First heading' });
  await patch(base, `/api/artifacts/${made.id}`, { givenName: 'Mine' });
  await patch(base, `/api/artifacts/${made.id}`, { content: '# Second heading', title: 'New title' });
  assert.equal((await listed(base)).name, 'Mine');
  await post(base, `/api/artifacts/${made.id}/restore`, { version: 0 });
  assert.equal((await listed(base)).name, 'Mine');

  const cleared = await patch(base, `/api/artifacts/${made.id}`, { givenName: '   ' });
  assert.equal('givenName' in cleared.body, false);
  assert.equal((await listed(base)).name, 'First heading');
});

test('a given name has no control or direction characters and at most 120 characters', async (t) => {
  const { base } = await startApp(t);
  const made = await newArtifact(base);
  const dirty = await patch(base, `/api/artifacts/${made.id}`, { givenName: 'a\u202Egpj.exe\u0000b\nc\u2066<b>' });
  assert.equal(dirty.body.givenName, 'agpj.exeb c<b>'); // controls are dropped, a line break is a space; markup is kept as text: the screen never reads it as HTML
  const long = await patch(base, `/api/artifacts/${made.id}`, { givenName: 'x'.repeat(200) });
  assert.equal(long.body.givenName.length, 120);
  const odd = await patch(base, `/api/artifacts/${made.id}`, { givenName: 7 });
  assert.equal('givenName' in odd.body && typeof odd.body.givenName !== 'string', false);
});
