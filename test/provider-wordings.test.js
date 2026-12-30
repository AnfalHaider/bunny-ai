// How a provider's own words are read: the account is out of money or quota, or the chat is too long for the model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { failureKind, outOfCredits, tooLongForModel } from '../src/server/unavailable.js';

const reason = (message) => failureKind({ code: 'chat.http', message }).reason;

test('a used-up quota or balance is read as out of credit', () => {
  for (const m of [
    'The provider answered 429: You exceeded your current quota, please check your plan and billing details.',
    'The provider answered 429: insufficient_quota',
    'The provider answered 429: Monthly quota exhausted',
    'The provider answered 400: Account balance depleted',
    'The provider answered 429: You are out of budget',
  ]) { assert.equal(outOfCredits(m), true, m); assert.equal(reason(m), 'credits', m); }
});

test('a limit that passes by itself is not out of credit', () => {
  for (const m of [
    'The provider answered 429: Quota exceeded for quota metric \'Generate requests\' and limit \'requests per minute\'.',
    'The provider answered 429: You exceeded your current quota. For more information head to https://ai.google.dev/gemini-api/docs/rate-limits. Please retry in 12.5s.',
    'The provider answered 429: token_quota_exceeded: tokens per minute limit reached',
    'The provider answered 429: Rate limit exceeded',
  ]) { assert.equal(outOfCredits(m), false, m); assert.equal(reason(m), 'rate-limit', m); }
});

test('more ways of saying the chat is too long for the model', () => {
  for (const m of [
    'Range of input length should be [1, 30720]',
    'input tokens exceed the model context limit',
    'This request is too large for the model\'s configured input limit',
    'Number of input tokens exceeds maximum length',
    'Tokens in request more than max tokens allowed',
    'The maximum prompt length is 131072 but the request contains 140000 tokens',
    'Requested input length 40000 exceeds maximum input length 32768',
    'The input exceeds the maximum allowed input length of 128,000 tokens',
    'the request exceeds the available context size, try increasing it',
    '`inputs` tokens + `max_new_tokens` must be <= 32769',
    'Your request exceeded model token limit: 262144',
    'Prompt exceeds max length',
    'model_context_window_exceeded',
    'token limit exceeded',
    'context-window-overflowed',
    'request too large for model context',
  ]) assert.equal(reason(`The provider answered 400: ${m}`), 'context', m);
});

test('a throttle or an output limit is not a chat that is too long', () => {
  for (const m of [
    'The provider answered 429: too many tokens processed, please slow down',
    'The provider answered 400: Too many tokens, please wait before trying again.',
    'The provider answered 400: too many tokens: max_tokens must be less than or equal to 4096',
    'The provider answered 400: context window size must be positive',
    'daily token limit exceeded',
    'token limit exceeded per minute',
  ]) assert.equal(tooLongForModel(m), false, m);
});
