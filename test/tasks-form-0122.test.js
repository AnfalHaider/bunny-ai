import assert from 'node:assert/strict';
import test from 'node:test';

import { planToolDefinition, cleanTasks } from '../src/server/agentTools.js';
import { checkArgs } from '../src/server/harness/toolArgs.js';

// v0.1.22 (Tech Lead's yes to A): the model is shown ONE way to say a step is done (state: todo | doing | done); the old `done` flag is still accepted silently.
test('the schema the model sees offers state only, as todo, doing or done', () => {
  const item = planToolDefinition().function.parameters.properties.tasks.items;
  assert.deepEqual(Object.keys(item.properties).sort(), ['state', 'text']);
  assert.deepEqual(item.properties.state.enum, ['todo', 'doing', 'done']);
  assert.ok(!JSON.stringify(planToolDefinition()).includes('"done":{"type":"boolean"'));
});

test('a call that still sends `done` (habit, saved chats, old history) is accepted with no error, also under a strict schema', () => {
  const def = planToolDefinition();
  for (const tasks of [[{ text: 'a', done: true }, { text: 'b', done: false }], [{ text: 'a', state: 'done', done: true }, { text: 'b', state: 'doing' }], [{ text: 'a', state: 'Done' }]]) {
    const r = checkArgs('update_tasks', { tasks }, def, {});
    assert.ok(!r.error, JSON.stringify(r));
  }
  const strict = { ...planToolDefinition(), function: { ...planToolDefinition().function, parameters: { ...planToolDefinition().function.parameters, additionalProperties: false } } };
  assert.ok(!checkArgs('update_tasks', { tasks: [{ text: 'a', done: true }] }, strict, {}).error);
});

test('the list on screen is the same for old and new input', () => {
  const old = [{ text: 'a', done: true }, { text: 'b' }, { text: 'c', done: false }];
  const next = [{ text: 'a', state: 'done' }, { text: 'b', state: 'doing' }, { text: 'c', state: 'todo' }];
  assert.deepEqual(cleanTasks(old), cleanTasks(next));
  assert.deepEqual(cleanTasks([{ text: 'a', state: 'done', done: true }]), [{ text: 'a', done: true, state: 'done' }]);
});
