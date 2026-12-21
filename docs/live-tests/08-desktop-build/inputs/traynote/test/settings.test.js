import test from 'node:test';
import assert from 'node:assert/strict';
import { load, save, DEFAULTS } from '../src/settings.js';

test('load fills defaults', () => assert.deepEqual(load('{}'), DEFAULTS));
test('load survives bad json', () => assert.deepEqual(load('nope'), DEFAULTS));
test('save then load round trips', () => assert.deepEqual(load(save({ theme: 'dark' })).theme, 'dark'));
