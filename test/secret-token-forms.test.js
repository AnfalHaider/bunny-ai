import { test } from 'node:test';
import assert from 'node:assert/strict';

import { looksSecret, redactSecrets } from '../src/server/secretLike.js';

/** Key-shaped words of more kinds are recognised in a file's text and are not quoted back. All values are made up. */

const TOKENS = {
  'glpat-': 'glpat-' + 'Ab3dEf6hJk9mNp2qRs5T',
  'npm_': 'npm_' + 'Ab3dEf6hJk9mNp2qRs5tUv8wXy1zAb3dEf6h',
  'hf_': 'hf_' + 'Ab3dEf6hJk9mNp2qRs5tUv8wXy1zAb3dEf',
  'ASIA': 'ASIA' + 'AB3DEF6HJK9MNP2Q',
  'LTAI': 'LTAI' + 'Ab3dEf6hJk9mNp2qRs5t',
  'AKID': 'AKID' + 'Ab3dEf6hJk9mNp2qRs5tUv8wXy1zAb3d',
  'whsec_': 'whsec_' + 'Ab3dEf6hJk9mNp2qRs5tUv8wXy1zAb3d',
};
for (const [kind, token] of Object.entries(TOKENS)) {
  test(`a made-up ${kind} token in a file's text is recognised and not quoted back`, () => {
    const line = `deploy line: ${token} end`;
    assert.equal(looksSecret(line), true, `${kind} is not recognised`);
    assert.doesNotMatch(redactSecrets(`The provider said: ${line}`), new RegExp(token.slice(0, 14).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${kind} was quoted back`);
  });
}
test('twin: ordinary words are not taken for a key', () => {
  for (const line of ['the ASIA region report is due', 'AKID is a name in this list', 'hf_ is a prefix people write about', 'see npm_config docs', 'LTAI project notes']) assert.equal(looksSecret(line), false, line);
});
