// A connector's tool shapes that some providers refuse (Gemini, Kimi) are restated when the tools are listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSchema } from '../src/server/mcp.js';

test('required names only declared properties, at every depth', () => {
  const out = cleanSchema({ type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'string' } }, required: ['b', 'x'] } }, required: ['a', 'gone'] });
  assert.deepEqual(out.required, ['a']);
  assert.deepEqual(out.properties.a.required, ['b']);
  assert.deepEqual(cleanSchema({ required: ['x'] }).required, []);
});

test('old-style bounds, tuples and an enum without a type are restated', () => {
  const p = cleanSchema({ properties: {
    n: { type: 'number', minimum: 1, exclusiveMinimum: true, maximum: 9, exclusiveMaximum: false },
    one: { type: 'array', items: [{ type: 'string' }] },
    two: { type: 'array', prefixItems: [{ type: 'string' }, { type: 'number' }] },
    e: { enum: ['a', 'b'] },
    en: { enum: [1, null] },
  } }).properties;
  assert.deepEqual(p.n, { type: 'number', exclusiveMinimum: 1, maximum: 9 });
  assert.deepEqual(p.one.items, { type: 'string' });
  assert.deepEqual(p.two, { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }] } });
  assert.equal(p.e.type, 'string');
  assert.deepEqual(p.en.type, ['number', 'null']);
});

test('values are left as written, and a very deep schema does not break the listing', () => {
  const value = { required: ['x'], properties: {} };
  assert.deepEqual(cleanSchema({ properties: { a: { type: 'object', default: value, enum: [value] } } }).properties.a.default, value);
  let deep = { type: 'string' };
  for (let i = 0; i < 100_000; i += 1) deep = { type: 'array', items: deep };
  assert.equal(cleanSchema({ properties: { deep } }).type, 'object');
});
