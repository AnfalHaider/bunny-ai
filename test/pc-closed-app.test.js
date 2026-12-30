// Through the app: a file closed by a folder's read-deny rule is not found by Search this PC; an open one beside it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pcWorld } from './support/pc-world.mjs';

test('a file closed by a folder\'s rule is neither named nor read; the open one is, and nothing names what was left out', async (t) => {
  const world = await pcWorld(t, {
    files: { 'Work/private/alpha-hidden.txt': 'alpha INSIDE-HIDDEN', 'Work/open/alpha-shown.txt': 'alpha INSIDE-SHOWN' },
    settings: { pcSearchEnabled: true, pcSearchAfter: 'read' },
    calls: [['search_pc', { terms: ['alpha'] }]],
  });
  const folders = { [join(world.dirs.home, 'Work')]: [{ kind: 'path', ops: 'reads', effect: 'deny', pattern: 'private/**' }] };
  const saved = await fetch(`${world.base}/api/permission-rules`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ global: [], folders }) });
  assert.equal(saved.status, 200);
  const { events } = await world.say('find alpha');
  const [answer] = world.toolAnswers();
  assert.match(answer, /alpha-shown\.txt/);
  assert.match(answer, /INSIDE-SHOWN/);
  const seen = answer + JSON.stringify(events);
  assert.doesNotMatch(seen, /alpha-hidden|INSIDE-HIDDEN/);
});
