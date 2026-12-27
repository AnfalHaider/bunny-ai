// A key that cannot be saved: the provider must not stay 'connecting', and the person gets a plain sentence, not the system's error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProviderRegistry, memorySecretStore } from '../src/providers/connections.js';

test('connect: when the key cannot be saved, the provider is left in "error" with a plain sentence', async () => {
  const secrets = { ...memorySecretStore(), set: async () => { throw new Error('powershell.exe exited with code 1: C:\\secret\\path'); } };
  const registry = createProviderRegistry({ secrets, probe: async () => ({ keyVerified: true }) });
  await assert.rejects(registry.connect('anthropic', { apiKey: 'sk-test-000000000000' }), (err) => err.code === 'secret.failed' && err.message === 'The key could not be saved on this computer. Try again.');
  const row = registry.list().find((p) => p.id === 'anthropic');
  assert.equal(row.status, 'error');
  assert.equal(row.lastError, 'The key could not be saved on this computer. Try again.');
  assert.equal(row.maskedKey, '');
});
