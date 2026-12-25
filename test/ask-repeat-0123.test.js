import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askGate, answered, forgetAnswers, sameOptions, differsInSubject } from '../src/server/harness/askGate.js';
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

test('one differing word is a different question: "the API" and "the tests" are both asked; a real rewording is still refused', (t) => {
  const c = ctx('d-subject'); t.after(() => forgetAnswers('d-subject'));
  const o = opts('Postgres', 'SQLite', 'MySQL');
  assert.equal(ask(c, 'Which database should the API use for orders?', o, 'Postgres.'), null);
  assert.equal(ask(c, 'Which database should the tests use for orders?', o), null, 'one content word differs: asked');
  assert.match(ask(c, 'Which database is the API meant to use for orders?', o)?.error ?? '', /already (asked this in other words|answered)/, 'a true rewording (same subject) is refused');
});

test('a number or a file name that differs makes a different question; other cases of differsInSubject', () => {
  assert.equal(differsInSubject('Which port should server 1 listen on?', 'Which port should server 2 listen on?'), true);
  assert.equal(differsInSubject('Which format should notes.md use?', 'Which format should plan.md use?'), true);
  assert.equal(differsInSubject('Do you want trading on weekdays only, weekends only, or both?', 'Should the shop open on weekdays, on weekends, or both?'), false, 'several words changed: a rewording');
  assert.equal(differsInSubject('Which database should the API use?', 'Which database should the API use?'), false);
  assert.equal(differsInSubject('Which database should the API use for orders?', 'Which database should the API use for the orders?'), false, 'only a filler word added');
});

// review (LOW): a near-duplicate is refused once per reply; asked again in changed words it goes to the person; the same text stays refused; the limit of three still counts
test('delete first / move last: refused once, then asked; the same text twice stays refused; the fourth question of a reply is still refused', (t) => {
  const c = ctx('d-once'); t.after(() => forgetAnswers('d-once'));
  const o = opts('Archive', 'Drafts', 'Old');
  assert.equal(ask(c, 'Which folder should I delete first: archive, drafts or old?', o, 'Archive.'), null);
  const moveLast = 'Which folder should I move last: archive, drafts or old?';
  const r1 = ask(c, moveLast, o);
  assert.match(r1?.error ?? '', /Use that answer only if yours is the same question\. If it is about another action or thing, ask it again and name what is different/);
  assert.equal(c.state.b.asks.count, 1, 'the refusal did not use up one of the three');
  assert.match(ask(c, moveLast, o)?.error ?? '', /already asked this, and the person answered/, 'the very same text stays refused');
  assert.equal(ask(c, 'This is about moving, not deleting. Which folder should I move last: archive, drafts or old?', o, 'Drafts.'), null, 'changed wording: asked');
  assert.equal(c.state.b.asks.count, 2);
  assert.equal(ask(c, 'Who owns the backup disk after the move, and where is it kept?', opts('Me', 'Ops', 'Vendor'), 'Ops.'), null, 'third question');
  assert.match(ask(c, 'Which colour should the label on the backup disk be?', opts('Red', 'Blue'))?.error ?? '', /asked enough in this reply/, 'the fourth is refused');
});

test('the memory of refused texts belongs to one reply: a new reply refuses a near-duplicate once again', (t) => {
  const first = ctx('d-reply'); t.after(() => forgetAnswers('d-reply'));
  const o = opts('Archive', 'Drafts', 'Old');
  assert.equal(ask(first, 'Which folder should I delete first: archive, drafts or old?', o, 'Archive.'), null);
  const q = 'Which folder should I move last: archive, drafts or old?';
  assert.ok(ask(first, q, o)?.error);
  const next = ctx('d-reply'); // same chat, a new reply: fresh state
  assert.ok(ask(next, q, o)?.error, 'refused once again in the new reply');
});
