import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildChecklist, finishCheck } from '../src/server/harness/checklist.js';
import { afterTool } from '../src/server/harness/afterTool.js';

const AUDIT_REPLY = 'Changed: Updated out/audit.md with the ranked audit findings.\nChecked: Read index.html and app.js; confirmed each issue (broken navigation link, dead Export button, missing input validation).\nLeft: Nothing; the audit is complete.';
const SPEC_REPLY = 'Changed: Created out/spec.md, a short specification for the tool-lending app.\nChecked: Read idea.md and notes.md for scope, budget and timeline.\nLeft: No open items; the specification is saved.';
function run(request, steps, reply, read = ['index.html', 'app.js']) {
  const ctx = { chatId: 'c', workMode: 'code', permissionMode: 'smart', root: null, typed: [request], state: { checklist: [], tasks: [], asked: [], sources: [], limits: null, approvals: {} } };
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = steps.map((text, i) => ({ text, done: false, state: i ? 'todo' : 'doing' }));
  for (const path of read) afterTool(ctx, 'read_file', { path }, 'text');
  const first = finishCheck(ctx, reply); const second = finishCheck(ctx, reply); // a real gap: one nudge, then the note
  return `${first.nudge ?? ''} ${first.note ?? ''} ${second.note ?? ''}`;
}
const AUDIT = 'Audit this small to-do web app. Look for broken links, missing input checks and dead buttons. List every finding found (where, which kind).';
const AUDIT_STEPS = ['Audit this small to-do web app', 'Look for broken links, missing input checks and dead buttons', 'List every finding found (where, which kind)'];
const FIT = 'Tell me at the end if anything I gave you did not fit together.';

test('the audit steps are done when the reply speaks about them', () => {
  assert.doesNotMatch(run(AUDIT, AUDIT_STEPS, AUDIT_REPLY), /not done/);
});
test('"tell me if ..." is still reported when the reply says nothing about it', () => {
  assert.match(run(FIT, [FIT.slice(0, -1)], SPEC_REPLY, ['idea.md', 'notes.md']), /step not done: "Tell me at the end if anything/);
  assert.match(run(FIT, [FIT.slice(0, -1)], 'Changed: a.\nChecked: b.\nLeft: nothing.'), /step not done: "Tell me at the end if anything/);
});
test('a step about another subject is still reported, whatever the reply says', () => {
  assert.match(run('List the open risks.', ['List the open risks'], 'Changed: Updated out/a.md.\nChecked: Read it.\nLeft: nothing.'), /step not done: "List the open risks"/);
});
test('real gaps are still reported', () => {
  assert.match(run(AUDIT, AUDIT_STEPS, AUDIT_REPLY, []), /step not done: "Audit this small to-do web app"/); // nothing was looked at
  assert.match(run(AUDIT, AUDIT_STEPS, 'Done.'), /step not done: "List every finding/);
  assert.match(run('Run the tests.', ['Run the tests'], AUDIT_REPLY), /step not done: "Run the tests"/);
  assert.match(run('Save the findings in out/audit.md.', ['Save the findings in out/audit.md'], AUDIT_REPLY), /step not done: "Save the findings in out\/audit\.md"/);
});