import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askGate, answered, forgetAnswers, sameOptions } from '../src/server/harness/askGate.js';
import { emptyState } from '../src/server/harness/index.js';

// v0.1.23 D: the same question in other words (same options) is not asked again; it does not use up one of the three questions of a reply.
const ctx = (id) => ({ chatId: id, typed: [], root: null, state: emptyState(), readLog: new Map() });
const opts = (...labels) => labels.map((label) => ({ label }));
const ask = (c, question, choices, answer) => { const r = askGate(c, { question, choices }); if (!r && answer) answered(c, { question, choices }, { text: answer }); return r; };

test('04b-1: "iOS, Android or both?" asked again as "iOS only, Android only, or both" is refused with the answer already given', (t) => {
  const c = ctx('d-04b-1'); t.after(() => forgetAnswers('d-04b-1'));
  assert.equal(ask(c, 'Is the recipe app intended to be a web app, a mobile app, or both?', opts('Web app', 'Mobile app', 'Both'), 'On a phone, in the kitchen, often with wet hands.'), null);
  assert.equal(ask(c, 'Should the app be built for iOS, Android, or both platforms?', opts('iOS', 'Android', 'Both'), 'On a phone, in the kitchen, often with wet hands.'), null, 'a follow-up on another topic: shares only "both"');
  const again = ask(c, 'Should the app support iOS only, Android only, or both iOS and Android?', opts('iOS only', 'Android only', 'Both iOS and Android'));
  assert.match(again?.error ?? '', /already asked this in other words, and the person answered: "On a phone/);
  assert.equal(c.state.b.asks.count, 2, 'the refused question did not use up one of the three');
  assert.equal(ask(c, 'Who will use it, and how many recipes will it hold?', opts('Just me', 'My family', 'The public'), 'About 200 recipes.'), null, 'a new topic still goes through');
});

test('stays silent: one shared option, different words, no options at all, a different topic with similar options', (t) => {
  const c = ctx('d-silent'); t.after(() => forgetAnswers('d-silent'));
  assert.equal(ask(c, 'Which colour theme should the app use?', opts('Light', 'Dark', 'Both'), 'Dark.'), null);
  // the same two options (Light, Dark) on another topic: the question words overlap by less than half, so it is asked
  assert.equal(ask(c, 'Should the logo be light or dark on the home screen?', opts('Light', 'Dark'), 'Light.'), null);
  // no options at all: only the old wording rule applies
  assert.equal(ask(c, 'How many recipes will the app hold at the start?', undefined, '200'), null);
});

test('sameOptions: needs two shared options; filler words and "only" are left out', () => {
  assert.equal(sameOptions(opts('iOS only', 'Android only', 'Both'), ['ios', 'android']), true);
  assert.equal(sameOptions(opts('Both', 'Neither'), ['both']), false);
  assert.equal(sameOptions(opts('Yes', 'No'), ['yes', 'no']), false, 'yes/no say nothing about the topic');
  assert.equal(sameOptions(undefined, ['ios', 'android']), false);
  assert.equal(sameOptions(opts('Light', 'Dark'), ['light', 'dark']), true);
});
