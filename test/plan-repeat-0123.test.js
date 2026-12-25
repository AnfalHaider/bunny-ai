import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passesPlanRepeat, PLAN_REPEAT_NOTE } from '../src/server/harness/checklist.js';

// v0.1.23 B2: the same update_tasks three times goes on once per reply without asking the person; every other repeat still asks.
test('the same plan three times passes once, then asks as before', () => {
  const sig = 'update_tasks|{"tasks":[{"text":"Read team.md","state":"done"}]}';
  assert.equal(passesPlanRepeat('repeat', sig, false), true);
  assert.equal(passesPlanRepeat('repeat', sig, true), false, 'a second time in one reply asks');
});

test('stays silent for anything that is not a repeated plan: another step repeated, tokens, stalled', () => {
  assert.equal(passesPlanRepeat('repeat', 'run_command|{"command":"npm test"}', false), false);
  assert.equal(passesPlanRepeat('repeat', 'write_file|{"path":"a.md"}', false), false);
  assert.equal(passesPlanRepeat('tokens', 'update_tasks|{}', false), false);
  assert.equal(passesPlanRepeat('stalled', 'update_tasks|{}', false), false);
  assert.equal(passesPlanRepeat('repeat', '', false), false);
  assert.equal(passesPlanRepeat('repeat', undefined, false), false);
  assert.match(PLAN_REPEAT_NOTE, /plan is already shown/);
});
