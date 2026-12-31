/** The words the band chooses. `say` gives back the key, so only the choice is tested. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { matchMedia: undefined }; // the page's modules look for a window as they load
const { bandWords } = await import('../src/ui/recovery-band.js');

const say = (key) => key;

test('a held file says it could not be opened, and offers no choice', () => {
  for (const store of ['settings', 'hooks', 'connections', 'providers']) {
    const band = bandWords([{ store, held: true, copyFrom: null }], say);
    assert.equal(band.title, `recovery.heldTitle.${store}`);
    assert.match(band.rows[0].first, /^recovery\.inUse /);
    assert.equal(band.rows[0].rest, store === 'settings' ? 'recovery.held' : 'recovery.heldShort');
    assert.deepEqual(band.rows[0].acts, []);
  }
});

test('several files: the old files are mentioned once, under the title', () => {
  const band = bandWords([{ store: 'hooks', copyFrom: null }, { store: 'providers', copyFrom: null }], say);
  assert.equal(band.title, 'recovery.title.many');
  assert.match(band.under, /^recovery\.manyKept/);
  assert.deepEqual(band.rows.map((r) => r.rest), ['', '']);
  assert.equal(bandWords([{ store: 'hooks', copyFrom: null }], say).under, '');
});

test('every band says what Auto does: once under the title for several files, never twice with settings', () => {
  for (const store of ['hooks', 'connections', 'providers']) {
    assert.match(bandWords([{ store, copyFrom: null }], say).rows[0].first, / recovery\.autoUntilChoose$/);
    assert.match(bandWords([{ store, held: true, copyFrom: null }], say).rows[0].first, / recovery\.autoAsks$/);
  }
  const two = bandWords([{ store: 'hooks', copyFrom: null }, { store: 'providers', copyFrom: null }], say);
  assert.equal(two.under, 'recovery.manyKept recovery.autoUntilChoose');
  assert.doesNotMatch(two.rows.map((r) => r.first).join(' '), /auto/);
  const withSettings = bandWords([{ store: 'settings', copyFrom: null }, { store: 'hooks', copyFrom: null }], say);
  assert.equal(withSettings.under, 'recovery.manyKept');
  assert.doesNotMatch(withSettings.rows.map((r) => r.first).join(' '), /auto/);
});

test('several files: the settings row is its one sentence', () => {
  const band = bandWords([{ store: 'settings', copyFrom: '2026-12-30T18:40:00.000Z' }, { store: 'hooks', copyFrom: null }], say);
  assert.deepEqual([band.rows[0].first, band.rows[0].rest], ['recovery.first', '']);
});
