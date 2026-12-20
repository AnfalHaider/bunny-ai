import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relistReason, LOCAL_RETRY_BACKOFF_MS } from '../src/server/mcp.js';

// E8 (live-test audit): a local connector that failed its start is tried once more per chat, after a wait; never in a loop.
const now = Date.parse('2026-12-21T10:00:00Z');
const failed = (agoMs) => ({ type: 'local', status: 'error', tools: [], checkedAt: new Date(now - agoMs).toISOString() });

test('a local connector in error is retried once the backoff has passed', () => {
  assert.equal(relistReason(failed(LOCAL_RETRY_BACKOFF_MS + 1000), now), 'retry-local');
  assert.equal(relistReason({ type: 'local', status: 'error', tools: [] }, now), 'retry-local', 'no time on file: try');
});

test('not before the backoff (it just failed in this very chat)', () => {
  assert.equal(relistReason(failed(5000), now), null);
});

test('only once per chat: after the retry is marked, it is left alone', () => {
  assert.equal(relistReason(failed(120_000), now, { localRetried: true }), null);
});

test('the other cases are as before: a remote one in error retries, a new one lists, a fresh list is kept, a connected local one is kept', () => {
  assert.equal(relistReason({ type: 'http', status: 'error', tools: [] }, now), 'retry');
  assert.equal(relistReason({ type: 'local', status: 'unknown', tools: [] }, now), 'new');
  assert.equal(relistReason({ type: 'local', status: 'connected', tools: [{ name: 'a' }], checkedAt: new Date(now - 1000).toISOString() }, now), null);
});
