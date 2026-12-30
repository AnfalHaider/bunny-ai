// A header that gives its head counts as one number per layer is read, so the memory for a long chat is worked out, not guessed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kvBytesPerToken, readGguf } from '../src/server/ggufHeader.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { chooseContext, GB } from '../src/server/localFit.js';

// the shape of the measured file (Inkling-2-Mini): 24 layers, 2304 wide, 24 heads and 8 key-value heads per layer, keys and values 128 wide
const num = (n, bytes) => { const b = Buffer.alloc(bytes); if (bytes === 8) b.writeBigUInt64LE(BigInt(n)); else b.writeUInt32LE(n); return b; };
const str = (s) => Buffer.concat([num(Buffer.byteLength(s), 8), Buffer.from(s)]);
const u32 = (key, v) => Buffer.concat([str(key), num(4, 4), num(v, 4)]);
const list = (key, values) => Buffer.concat([str(key), num(9, 4), num(4, 4), num(values.length, 8), ...values.map((v) => num(v, 4))]);
const text = (key, v) => Buffer.concat([str(key), num(8, 4), str(v)]);
async function facts(t, entries) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-kv-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const all = [text('general.architecture', 'llama'), ...entries];
  const file = join(dir, 'm.gguf');
  await writeFile(file, Buffer.concat([Buffer.from('GGUF'), num(3, 4), num(0, 8), num(all.length, 8), ...all]));
  return readGguf(file);
}
const shape = [u32('llama.block_count', 24), u32('llama.embedding_length', 2304)];
const lists = [list('llama.attention.head_count', Array(24).fill(24)), list('llama.attention.head_count_kv', Array(24).fill(8))];
const widths = [u32('llama.attention.key_length', 128), u32('llama.attention.value_length', 128)];

test('per-layer head counts are summed over the layers', async (t) => {
  assert.equal(kvBytesPerToken(await facts(t, [...shape, ...lists, ...widths])), 98_304);
  assert.equal(kvBytesPerToken(await facts(t, [...shape, ...lists])), 73_728);
});

test('one number per file is worked out the same way, with the wider keys the file names', async (t) => {
  const one = [u32('llama.attention.head_count', 24), u32('llama.attention.head_count_kv', 8)];
  assert.equal(kvBytesPerToken(await facts(t, [...shape, ...one, ...widths])), 98_304);
  assert.equal(kvBytesPerToken(await facts(t, [...shape, ...one])), 73_728);
  // Qwen3 4B's numbers: 36 layers, 2560 wide, 32 heads, 8 key-value heads, keys 128 (the model list has the same 147,456)
  const qwen = [u32('llama.block_count', 36), u32('llama.embedding_length', 2560), u32('llama.attention.head_count', 32), u32('llama.attention.head_count_kv', 8), ...widths];
  assert.equal(kvBytesPerToken(await facts(t, qwen)), 147_456);
});

test('a list that does not cover every layer, or holds a zero, keeps the generous guess', async (t) => {
  const short = [list('llama.attention.head_count', Array(23).fill(24)), lists[1]];
  const zero = [lists[0], list('llama.attention.head_count_kv', [0, ...Array(23).fill(8)])];
  assert.equal(kvBytesPerToken(await facts(t, [...shape, ...short])), 131_072);
  assert.equal(kvBytesPerToken(await facts(t, [...shape, ...zero])), 131_072);
  assert.equal(kvBytesPerToken(await facts(t, shape)), 131_072);
});

test('the measured file now gets 16,384 where it got 8,192', async (t) => {
  const pc = { freeRam: 14.6 * GB, gpu: false };
  const model = { size: 11_425_259_648, nativeCtx: 1_048_576, kvBytesPerToken: kvBytesPerToken(await facts(t, [...shape, ...lists, ...widths])) };
  assert.equal(chooseContext({ ...model, kvBytesPerToken: 131_072 }, pc).ctx, 8192);
  assert.equal(chooseContext(model, pc).ctx, 16384);
});

test('a stored figure that was too low is raised when the file is read again; a higher one stays', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-kv-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const own = (id, kv) => ({ id, name: id, real: join(dir, id), kvBytesPerToken: kv, size: 1, fileType: null });
  await writeFile(join(dir, 'local-places.json'), JSON.stringify({ own: [own('low', 92_160), own('high', 200_000), own('gone', 5)] }));
  const header = { blockCount: 36, embeddingLength: 2560, headCount: 32, headCountKv: 8, keyLength: 128, valueLength: 128 };
  const places = createPlaces({ dataDir: dir, rules: {}, readHeader: async (file) => { if (file.endsWith('gone')) throw new Error('missing'); return header; } });
  assert.deepEqual((await places.ownList()).map((o) => o.kvBytesPerToken), [147_456, 200_000, 5]);
  assert.match(await readFile(join(dir, 'local-places.json'), 'utf8'), /147456/);
});
