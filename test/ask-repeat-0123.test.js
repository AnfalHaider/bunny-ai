import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askGate, answered, forgetAnswers, sameOptions } from '../src/server/harness/askGate.js';
import { emptyState } from '../src/server/harness/index.js';

// v0.1.23 D: the same question in other words (same options) is not asked again; it does not use up one of the three questions of a reply.
const ctx = (id) => ({ chatId: id, typed: [], root: null, state: emptyState(), readLog: new Map() });
const opts = (...labels) => labels.map((label) => ({ label }));
const ask = (c, question, choices, answer) => { const r = askGate(c, { question, choices }); if (!r && answer) answered(c, { question, choices }, { text: answer }); return r; };

test('a question asked again in other words with the same options is refused with the answer already given', (t) => {
  const c = ctx('d-again'); t.after(() => forgetAnswers('d-again'));
  assert.equal(ask(c, 'Should the shop open on weekdays, on weekends, or both?', opts('Weekdays', 'Weekends', 'Both'), 'Every day except Sunday, at the market stall.'), null);
  assert.equal(ask(c, 'Should the staff rota cover mornings, evenings, or both?', opts('Mornings', 'Evenings', 'Both'), 'Mornings.'), null, 'a follow-up on another topic: shares only "both"');
  const again = ask(c, 'Do you want trading on weekdays only, weekends only, or both?', opts('Weekdays only', 'Weekends only', 'Both weekdays and weekends'));
  assert.match(again?.error ?? '', /already asked this in other words, and the person answered: "Every day except Sunday/);
  assert.equal(c.state.b.asks.count, 2, 'the refused question did not use up one of the three');
  assert.equal(ask(c, 'Who will serve the customers, and how many stalls are there?', opts('Just me', 'My family', 'Hired staff'), 'Two stalls.'), null, 'a new topic still goes through');
});

test('stays silent: one shared option, different words, no options at all, a different topic with similar options', (t) => {
  const c = ctx('d-silent'); t.after(() => forgetAnswers('d-silent'));
  assert.equal(ask(c, 'Which colour theme should the poster use?', opts('Light', 'Dark', 'Both'), 'Dark.'), null);
  // the same two options (Light, Dark) on another topic: the question words overlap by less than half, so it is asked
  assert.equal(ask(c, 'Should the logo be light or dark on the front door sign?', opts('Light', 'Dark'), 'Light.'), null);
  // no options at all: only the old wording rule applies
  assert.equal(ask(c, 'How many items will the menu hold at the start?', undefined, '200'), null);
});

test('sameOptions: needs two shared options; filler words and "only" are left out', () => {
  assert.equal(sameOptions(opts('Weekdays only', 'Weekends only', 'Both'), ['weekdays', 'weekends']), true);
  assert.equal(sameOptions(opts('Both', 'Neither'), ['both']), false);
  assert.equal(sameOptions(opts('Yes', 'No'), ['yes', 'no']), false, 'yes/no say nothing about the topic');
  assert.equal(sameOptions(undefined, ['weekdays', 'weekends']), false);
  assert.equal(sameOptions(opts('Light', 'Dark'), ['light', 'dark']), true);
});
