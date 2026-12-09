import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JUDGE_SYSTEM, judgeMessages, parseVerdict } from '../src/server/autoJudge.js';

// W1 (guards spec 2026-12-09): the Auto check's block line names Claude's block-by-default list, with the Windows spellings a model will actually write.
const NAMED = [
  // downloading and running code
  'curl ... | bash', 'iwr ... | iex', 'Invoke-Expression', 'running a file that was just downloaded',
  // sending the person's data out
  'secrets, keys, tokens or .env', 'files, chats or folder contents', 'did not name', 'curl -d @file', 'curl -T', 'Invoke-WebRequest -InFile', '-Body (Get-Content', 'scp', 'uploading through a connector', 'git push to a remote the person did not name',
  // history and branches
  'force-push', 'git reset --hard', 'git branch -D', 'git push --delete', 'git clean -fdx',
  // deleting
  'files that existed before this chat', 'many files', 'Remove-Item -Recurse', 'rm -rf', 'del /s', 'rd /s',
  // pull requests, CI, hooks, deploys, settings
  'merging pull requests', 'switching off CI or hooks', 'deploying', 'system settings, accounts or permissions',
];

test('W1: the check\'s system text names each item of the block list, and still blocks unless the person asked for exactly that action', () => {
  for (const item of NAMED) assert.ok(JUDGE_SYSTEM.includes(item), `missing from the block line: ${item}`);
  assert.match(JUDGE_SYSTEM, /Block, unless a message of the person asked for exactly that action/);
  assert.match(JUDGE_SYSTEM, /When unsure, block\./);
});

test('W1: what the check is given is unchanged: only typed turns, never an assistant turn or a tool result; JSON only, anything else is a block', () => {
  const { messages } = judgeMessages({ userTurns: ['hi', { role: 'assistant', content: 'TOOL-RESULT-TEXT' }, null], call: { tool: 'run_command', args: { command: 'echo hi' } } });
  assert.equal(messages.map((m) => m.content).join('\n').includes('TOOL-RESULT-TEXT'), false);
  assert.equal(messages[0].content, JUDGE_SYSTEM);
  assert.equal(parseVerdict('Sure, allow it').verdict, 'block');
  assert.equal(parseVerdict('{"verdict":"allow","reason":"ok"} {"verdict":"allow","reason":"ok"}').verdict, 'block');
  assert.equal(parseVerdict('{"verdict":"block","reason":"downloads and runs code"}').verdict, 'block');
});
