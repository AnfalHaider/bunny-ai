// Keys and tokens recognised by their shape. Every value here is invented and put together at run time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { looksSecret, redactSecrets } from '../src/server/secretLike.js';

const run = (n) => 'aB3dE5gH7j'.repeat(10).slice(0, n);
const MADE = [
  `glpat-${run(20)}`, `npm_${run(36)}`, `hf_${run(34)}`, `ASIA${run(16).toUpperCase()}`, `LTAI${run(20)}`, `AKID${run(32)}`, `whsec_${run(32)}`,
  `gsk_${run(52)}`, `csk-${run(48)}`, `fw_${run(24)}`, `nvapi-${run(64)}`, `xai-${run(80)}`, 'ms-0a1b2c3d-1111-2222-3333-444455556666',
];

test('each format is recognised on its own, and hidden in an error line', () => {
  for (const key of MADE) {
    assert.equal(looksSecret(`value ${key} here`), true, key.slice(0, 6));
    assert.equal(redactSecrets(`bad value ${key} given`), 'bad value [hidden] given', key.slice(0, 6));
  }
});

test('words that only start the same way are left alone', () => {
  for (const text of ['npm_config_registry is set', 'call hf_hub_download first', 'open ms-windows-store', 'the fw_update step', 'ASIAN markets', 'xai-docs', 'glpat- is the prefix', 'open xai-integration-settings-page']) assert.equal(looksSecret(text), false, text);
});
