// Why a model program did not start, or stopped, in plain words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isFault, plainReason } from '../src/server/localRuntime.js';

const FAULT = 'The model program stopped because of a fault. Try again. If it keeps happening, try another model.';

test('more ways of saying there was not enough memory', () => {
  for (const line of ['error: not enough memory', 'insufficient memory to continue', 'llama_init: allocation failed', 'failed to reserve graph', 'vk_error_out_of_device_memory']) {
    assert.equal(plainReason(line).code, 'local.memory', line);
  }
});

test('a Windows fault code is said as a fault, as the runner passes it on or signed', () => {
  for (const code of [0xC0000005, 0xC0000409, 0xC000001D, 0xC0000005 | 0]) {
    assert.equal(isFault(code), true, String(code));
    assert.equal(plainReason('ggml_vulkan: Found 1 Vulkan devices', code).message, FAULT);
  }
  assert.equal(isFault(1), false);
  assert.equal(isFault(null), false);
  assert.equal(plainReason('error: out of memory', 0xC0000409).code, 'local.memory', 'what the program said comes first');
});

test('the graphics card is blamed only for words about it failing, not for naming it', () => {
  assert.equal(plainReason('ggml_vulkan: Found 1 Vulkan devices:\nload_backend: loaded GPU backend\nsomething unexpected').code, 'local.exited');
  for (const line of ['Vulkan: no devices found', 'ggml_vulkan: vk::createInstance failed', 'error: GPU not found', 'failed to initialize Vulkan backend']) {
    assert.equal(plainReason(line).code, 'local.gpu', line);
  }
});
