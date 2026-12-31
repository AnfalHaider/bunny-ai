/** The words the band chooses. `say` gives back the key, so only the choice is tested. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandWords } from '../src/ui/recovery-band.js';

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
  assert.equal(band.under, 'recovery.manyKept');
  assert.deepEqual(band.rows.map((r) => r.rest), ['', '']);
  assert.equal(bandWords([{ store: 'hooks', copyFrom: null }], say).under, '');
});
