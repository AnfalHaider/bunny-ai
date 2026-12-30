// The offline model list carries no memory minimum: whether a model fits is worked out from its size and its cache per token (localFit.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('no entry of the model list has a minimum-memory setting that nothing reads', async () => {
  const { models } = JSON.parse(await readFile(new URL('../src/providers/localModels.json', import.meta.url), 'utf8'));
  for (const model of models) assert.equal(model.minRamGB, undefined, model.id);
});
