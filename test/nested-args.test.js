/** The argument check also looks inside lists of objects. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkArgs } from '../src/server/harness/toolArgs.js';
import { workspaceToolDefinitions } from '../src/server/workspace.js';

const multiEdit = workspaceToolDefinitions().find((d) => d.function.name === 'multi_edit');
const def = (properties) => ({ type: 'function', function: { name: 't', parameters: { type: 'object', properties } } });

test('replace_all written as text inside an edit is read as true or false', () => {
  const sent = { path: 'a.txt', edits: [{ old_text: 'x', new_text: 'y', replace_all: 'true' }, { old_text: 'a', new_text: 'b', replace_all: 'False' }] };
  assert.deepEqual(checkArgs('multi_edit', sent, multiEdit).args.edits.map((e) => e.replace_all), [true, false]);
  assert.equal(sent.edits[0].replace_all, 'true', 'what the model sent is not changed');
});

test('a list sent as JSON text is looked into too', () => {
  const sent = { path: 'a.txt', edits: JSON.stringify([{ old_text: 'x', new_text: 5, replace_all: '1' }]) };
  assert.deepEqual(checkArgs('multi_edit', sent, multiEdit).args.edits, [{ old_text: 'x', new_text: '5', replace_all: true }]);
});

test('nested: numbers, choices and objects in objects follow the schema; what cannot be repaired is left as sent', () => {
  const d = def({
    list: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, how: { type: 'string', enum: ['end', 'start'] }, at: { type: 'object', properties: { line: { type: 'integer' } } } } } },
    one: { type: 'object', properties: { yes: { type: 'boolean' } } },
  });
  const { args } = checkArgs('t', { list: [{ n: '3', how: 'END', at: { line: '7' }, extra: '1' }, { n: 'three', how: 'middle' }, 'loose', null], one: { yes: 'no' } }, d);
  assert.deepEqual(args.list, [{ n: 3, how: 'end', at: { line: 7 }, extra: '1' }, { n: 'three', how: 'middle' }, 'loose', null]);
  assert.deepEqual(args.one, { yes: false });
});
