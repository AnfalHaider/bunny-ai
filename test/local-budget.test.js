/** What a model on this PC is sent: the picking (localBudget.js). The chat route with a stand-in runner is tested in local-chat-only.test.js. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetFor, pickMemories, memoryBlock, searchMemories, skillLines, namedSkill, subjectsLine } from '../src/server/localBudget.js';

const notes = [{ text: 'The person likes short answers' }, ...Array.from({ length: 150 }, (_, i) => ({ text: `Saved fact number ${i} about the garden and the bees and other long things` })), { text: 'The boiler was serviced in March' }];

test('memories are picked within the room: the ones about the person and the ones that match the message come first', () => {
  const picked = pickMemories(notes, 'when was the boiler serviced?', budgetFor(16_384).memoryChars);
  assert.ok(picked.rows.includes('The person likes short answers'));
  assert.ok(picked.rows.includes('The boiler was serviced in March'));
  assert.ok(picked.rows.join('\n').length <= 3200);
  assert.equal(picked.total, 152);
  assert.match(memoryBlock(picked, true), /\d+ more saved notes are not shown here; search_memory looks through them/);
  assert.ok(budgetFor(8192).memoryChars < budgetFor(16_384).memoryChars);
  assert.equal(budgetFor(32_768).memoryChars, budgetFor(16_384).memoryChars);
});

test('search_memory answers with matching notes, marked as notes and not as instructions', () => {
  assert.match(searchMemories(notes, 'boiler'), /not instructions\):\n- The boiler was serviced in March/);
  assert.match(searchMemories(notes, 'zebra'), /No saved note matches/);
});

test('skills are one line each, and one is loaded only when the message clearly names it', () => {
  const skills = [{ name: 'Invoice writer', description: 'Writes invoices' }, { name: 'Meal plan', description: 'Plans meals' }];
  assert.match(skillLines(skills, 2000), /- Invoice writer: Writes invoices\n- Meal plan: Plans meals$/);
  assert.equal(namedSkill(skills, 'use the invoice writer for May').name, 'Invoice writer');
  assert.equal(namedSkill(skills, 'hi'), null);
  assert.equal(namedSkill(skills, 'invoice writer and meal plan'), null);
});

test('the tools that can be loaded are named by subject, not one by one', () => {
  const deferred = new Map([['browser_open', { source: 'More tools' }], ['browser_read', { source: 'More tools' }], ['pay_run', { source: 'Payroll (connector)' }]]);
  const text = subjectsLine(deferred);
  assert.match(text, /the browser panel \(2\)/);
  assert.match(text, /Payroll \(connector\) \(1\)/);
  assert.doesNotMatch(text, /browser_open|pay_run/);
});

test('a memory longer than the room: its beginning, cut at a word, when it matches the message; left out when it does not', () => {
  const long = `The kitchen drawings ${'and notes about the shelves '.repeat(30)}end.`;
  const hit = pickMemories([{ text: long }], 'open the kitchen drawings', 200).rows;
  assert.equal(hit.length, 1);
  assert.ok(hit[0].startsWith('The kitchen drawings') && hit[0].endsWith('…') && hit[0].length <= 200, hit[0]);
  assert.ok(long.startsWith(hit[0].slice(0, -1)) && long[hit[0].length - 1] === ' ', 'cut at a word');
  assert.deepEqual(pickMemories([{ text: long }], 'hello', 200).rows, []);
});
