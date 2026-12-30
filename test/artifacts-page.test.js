// The Artifacts page: finding old ones, a single delete that waits ten seconds, and a group delete that never takes a starred one.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shownList, chatGroups, askedNames, createDeleter } from '../src/ui/artifacts-view.js';
import { createArtifactStore } from '../src/server/artifacts.js';
import { remotePolicy } from '../src/server/remoteAccess.js';

const day = 86_400_000;
const now = Date.parse('2030-05-30T12:00:00Z');
const a = (id, over) => ({ id, name: id, title: id, preview: '', label: 'Page', sessionId: 's1', updatedAt: new Date(now - day).toISOString(), ...over });
const list = [a('b', { updatedAt: new Date(now - 40 * day).toISOString() }), a('c', { label: 'Code', sessionId: 's2' }), a('a', { updatedAt: new Date(now - 2 * day).toISOString(), preview: 'parcels' })];
const ids = (l) => l.map((x) => x.id);

test('search, age, kind and order', () => {
  assert.deepEqual(ids(shownList(list, {}, now)), ['c', 'a', 'b']);
  assert.deepEqual(ids(shownList(list, { sort: 'old' }, now)), ['b', 'a', 'c']);
  assert.deepEqual(ids(shownList(list, { sort: 'name' }, now)), ['a', 'b', 'c']);
  assert.deepEqual(ids(shownList(list, { days: 14 }, now)), ['b']);
  assert.deepEqual(ids(shownList(list, { kind: 'Code' }, now)), ['c']);
  assert.deepEqual(ids(shownList(list, { q: 'PARCEL' }, now)), ['a']);
  assert.deepEqual(chatGroups(shownList(list, {}, now)).map((g) => [g.sessionId, ids(g.items)]), [['s2', ['c']], ['s1', ['a', 'b']]]);
});

test('the delete question names up to five, then how many more', () => {
  assert.deepEqual(askedNames(['1', '2', '3']), ['1', '2', '3']);
  assert.deepEqual(askedNames(['1', '2', '3', '4', '5', '6', '7']), ['1', '2', '3', '4', '5', 'and 2 more']);
});

test('a single delete happens after ten seconds, and Undo stops it', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const gone = [];
  const d = createDeleter({ remove: (id) => gone.push(id) });
  d.add('x'); d.add('y');
  assert.ok(d.has('x'));
  mock.timers.tick(9_999);
  d.undo('y');
  assert.deepEqual(gone, []);
  mock.timers.tick(1);
  assert.deepEqual(gone, ['x']);
  mock.timers.tick(20_000);
  assert.deepEqual(gone, ['x']);
  mock.timers.reset();
});

test('the group delete keeps starred ones; kinds are labelled from the content', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-art-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createArtifactStore({ dir });
  const plain = await store.create({ title: 'Plain', content: 'words' });
  const starred = await store.create({ title: 'Starred', content: '<svg></svg>', kind: 'html' });
  const chart = await store.create({ title: 'Sales', content: '```chart\n{}\n```' });
  await store.update(starred.id, { starred: true });
  const got = await store.removeMany([plain.id, starred.id, 'not-an-id', chart.id.replace(/./, (c) => (c === '0' ? '1' : '0'))]);
  assert.deepEqual(got, { deleted: [plain.id], kept: [starred.id] });
  assert.deepEqual((await store.list()).map((x) => x.label).sort(), ['Chart', 'Drawing']);
});

test('a paired device reads pictures and gets no new way to delete', () => {
  const id = '0'.repeat(36);
  assert.equal(remotePolicy('GET', `/api/artifacts/${id}/picture`), true);
  assert.equal(remotePolicy('POST', '/api/artifacts/delete'), false);
  assert.equal(remotePolicy('DELETE', `/api/artifacts/${id}`), false);
});

test('the Select bar puts no empty item on the page', async () => {
  const page = await (await import('node:fs/promises')).readFile(new URL('../src/ui/artifacts.html', import.meta.url), 'utf8');
  const bar = page.slice(page.indexOf('bar.replaceChildren(el('), page.indexOf('async function load()'));
  assert.ok(bar.includes('starred'));
  assert.doesNotMatch(bar, /:\s*(null|undefined|false)\b/); // replaceChildren writes these as words
});

test('"By date" and "By chat" carry a class, so the plain-button rule does not mark both', async () => {
  const page = await (await import('node:fs/promises')).readFile(new URL('../src/ui/artifacts.html', import.meta.url), 'utf8');
  const two = [...page.matchAll(/<button[^>]*>(?=By (date|chat)<)/g)].map((m) => m[0]);
  assert.equal(two.length, 2);
  for (const b of two) assert.match(b, /\sclass="art-by"/);
});
