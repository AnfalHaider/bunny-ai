// A model on this PC has one waiting time: the chat and a sitting of the tool check use the same number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LOCAL_WAIT_SECONDS } from '../src/server/localCalls.js';

test('the tool check waits as long as a chat with a model on this PC: 10 minutes', async () => {
  assert.equal(LOCAL_WAIT_SECONDS, 600);
  const source = async (f) => readFile(new URL(`../src/server/${f}`, import.meta.url), 'utf8');
  assert.match(await source('localToolCheck.js'), /const DEFAULT_CAP_MS = LOCAL_WAIT_SECONDS \* 1000;/);
  assert.match(await source('localModelsReal.js'), /const CAP_MS = LOCAL_WAIT_SECONDS \* 1000;/);
});
