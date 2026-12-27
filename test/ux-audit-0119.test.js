// UX-AUDIT 0.1.19: the contrast of the state colours (item 7) and the shortcuts list (item 11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { shortcutGroups } from '../src/ui/shortcuts.js';

test('7: every state colour used as small text is 4.5:1 or better in both themes (scripts/contrast.mjs)', () => {
  const out = execFileSync(process.execPath, ['scripts/contrast.mjs'], { encoding: 'utf8' });
  assert.match(out, /every pair is 4\.5:1 or better/);
});

test('7: --danger is gone: the project Delete link and the sidebar tags use the theme tokens', () => {
  const css = readFileSync(new URL('../docs/design/bunny-app-bindings.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /var\(--danger/);
  assert.doesNotMatch(css, /#9a6b00|color: #1f8a5b; background: color-mix/);
  assert.match(css, /\.status-tag\.is-needs-you \{ color: var\(--warn-text\)/);
  assert.match(css, /\.status-tag\.is-ready \{ color: var\(--ok-text\)/);
});

test('11: the shortcuts list names the keys the page binds, with Ctrl on Windows and the command key on a Mac', () => {
  const win = shortcutGroups(false).flatMap((g) => g.items).map((i) => i.keys);
  assert.ok(win.includes('Ctrl+K') && win.includes('Ctrl+/') && win.includes('Ctrl+,') && win.includes('Ctrl+Enter'));
  const mac = shortcutGroups(true).flatMap((g) => g.items).map((i) => i.keys);
  assert.ok(mac.includes('⌘+K') && mac.includes('⌘+/'));
  const chat = readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8');
  assert.match(chat, /e\.key === '\/'\) \{ e\.preventDefault\(\); openShortcuts/);
  assert.match(chat, /e\.key === 'k' \|\| e\.key === 'K'/);
});

test('1: no page asks with the system confirm or prompt box any more; the one dialog (askConfirm) is used instead', () => {
  for (const f of ['chat.js', 'automation.html', 'customize.html', 'providers.html', 'settings.html']) {
    const src = readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /(?<![\w.])(?:window\.)?(?:confirm|prompt)\(/, `${f} still uses a system box`);
    if (f !== 'automation.html') assert.match(src, /askConfirm/, `${f} uses askConfirm`); // R6: its one question (a program on this PC) moved to Tools
  }
});

test('9: the first-run example prompts are one list, and the first-run setting is a known setting key', async () => {
  const { EXAMPLE_PROMPTS } = await import('../src/ui/first-run.js');
  assert.equal(EXAMPLE_PROMPTS.length, 3);
  const { ORDINARY_SETTING_KEYS } = await import('../src/server/settingKeys.js');
  assert.ok(ORDINARY_SETTING_KEYS.includes('firstRunDone'));
});

test('i18n: every key of the new confirm, undo, first-run and empty-state words exists in all four languages, and the old undo.confirm is gone', async () => {
  const { AGENT_STRINGS } = await import('../src/ui/i18n-agent.js');
  const mine = (k) => /^(confirm\.|undo\.confirm|undo\.file|firstRun\.|automation\.(toolsTitle|toolsSub|empty\.))/.test(k);
  const en = Object.keys(AGENT_STRINGS.en).filter(mine);
  assert.ok(en.length > 60, 'the English keys are there');
  for (const code of ['es', 'fr', 'ar']) {
    const have = new Set(Object.keys(AGENT_STRINGS[code]));
    assert.deepEqual(en.filter((k) => !have.has(k)), [], `${code} has every key`);
    for (const k of en) assert.notEqual(AGENT_STRINGS[code][k], AGENT_STRINGS.en[k], `${code} ${k} is translated, not copied`);
    assert.equal(have.has('undo.confirm'), false);
  }
  assert.equal('undo.confirm' in AGENT_STRINGS.en, false);
  const src = readFileSync(new URL('../src/ui/i18n-agent.js', import.meta.url), 'utf8');
  assert.equal((src.match(/MACHINE-WRITTEN/g) ?? []).length, 3, 'the Spanish, French and Arabic blocks say they were machine-written');
  // placeholders are kept in every language
  for (const k of en) for (const m of AGENT_STRINGS.en[k].match(/\{\w+\}/g) ?? []) for (const code of ['es', 'fr', 'ar']) assert.ok(AGENT_STRINGS[code][k].includes(m), `${code} ${k} keeps ${m}`);
});

test('N1: the connector confirm masks secret-looking values in the settings AND in the arguments, and shows everything else exactly', async () => {
  const { shownCommand, maskedArgs } = await import('../src/ui/mask-secrets.js');
  assert.deepEqual(maskedArgs(['-y', 'srv', '--api-key', 'sk-live-abcdef', '--token=tok123456', 'API_KEY=zzzz9999', '--root', 'C:\\My Notes', 'MODE=fast']),
    ['-y', 'srv', '--api-key', '••••cdef', '--token=••••3456', 'API_KEY=••••9999', '--root', '"C:\\My Notes"', 'MODE=fast']);
  assert.deepEqual(maskedArgs(['--password', 'abc', '--author', 'Sam']), ['--password', '••••', '--author', 'Sam'], 'only names that END with key, token, secret or password count');
  assert.deepEqual(maskedArgs(['-y', '--no-auth', '@someone/server-x']), ['-y', '--no-auth', '@someone/server-x'], '--no-auth hides nothing');
  assert.deepEqual(maskedArgs(['--keyboard', 'us', 'server.js']), ['--keyboard', 'us', 'server.js'], '--keyboard is not a key');
  assert.deepEqual(maskedArgs(['--api-key', '@scope/pkg', '--token', '--verbose', '--secret', 'C:\\keys\\a.pem']), ['--api-key', '@scope/pkg', '--token', '--verbose', '--secret', '"C:\\keys\\a.pem"'.replace(/"/g, '')], 'a next argument that starts with - or @ or holds a path is shown');
  assert.equal(shownCommand('npx', ['-y', '--no-auth', '@someone/server-x'], { MONKEY: 'abc', AUTHOR: 'Sam', MY_API_KEY: 'sk-12345678' }), 'MONKEY=••••\nAUTHOR=Sam\nMY_API_KEY=••••5678\nnpx -y --no-auth @someone/server-x'.replace('MONKEY=••••', 'MONKEY=••••'));
  assert.equal(shownCommand('npx', ['-y', 'srv', '--secret', 'hunter2hunter2'], { API_KEY: 'sk-abc123', REGION: 'eu' }), 'API_KEY=••••c123\nREGION=eu\nnpx -y srv --secret ••••ter2');
  assert.doesNotMatch(shownCommand('npx', ['--api-key=sk-verysecret'], {}), /verysecret/);
});

test('mask-paths-0119: a value is shown only when it starts like a path (C:\\ C:/ . / \\) or with - or @; a base64 token with a / inside is masked', async () => {
  const { maskedArgs } = await import('../src/ui/mask-secrets.js');
  assert.deepEqual(maskedArgs(['--token', 'abc/def+ghi==']), ['--token', '••••hi==']);
  assert.deepEqual(maskedArgs(['--api-key', './key.txt', '--token', 'C:\\keys\\k', '--secret', 'C:/keys/k', '--password', '/etc/pw', '--key', '\\\\host\\k']), ['--api-key', './key.txt', '--token', 'C:\\keys\\k', '--secret', 'C:/keys/k', '--password', '/etc/pw', '--key', '\\\\host\\k']);
  assert.deepEqual(maskedArgs(['--no-auth', '@someone/server-x', '--token', '@scope/pkg', '--key', '-v']), ['--no-auth', '@someone/server-x', '--token', '@scope/pkg', '--key', '-v']);
  assert.deepEqual(maskedArgs(['API_KEY=ab/cd+ef==', 'TOKEN=./t.txt']), ['API_KEY=••••ef==', 'TOKEN=./t.txt']);
});

test('mask-paths-0119: a value that names where a package comes from (a NAMED scheme) stays visible, its URL password hidden; any other word:value is masked; a drive path is shown; a base64 token is masked', async () => {
  const { maskedArgs } = await import('../src/ui/mask-secrets.js');
  const same = ['--api-key', 'github:user/repo', '--token', 'https://x/y', '--secret', 'npm:pkg', '--key', 'git+https://h/r.git', '--password', 'file:../p', '--token', 'C:\\keys\\k', '--from', 'git+ssh://git@h/r.git', '--key', 'gitlab:a/b', '--key', 'bitbucket:a/b', '--key', 'git:x', '--key', 'http://h/p'];
  assert.deepEqual(maskedArgs(same), same);
  assert.deepEqual(maskedArgs(['--token', 'admin:hunter2', 'API_KEY=user:p4ss', 'TOKEN=AKIAEXAMPLE:abc123']), ['--token', '••••ter2', 'API_KEY=••••p4ss', 'TOKEN=••••c123'], 'only the named schemes are sources');
  assert.deepEqual(maskedArgs(['--token', 'https://u:secret@x/y', 'API_KEY=git+https://me:pw123@h/r.git', '--key', 'https://noPassword@h/r']), ['--token', 'https://••••@x/y', 'API_KEY=git+https://••••@h/r.git', '--key', 'https://••••@h/r'], 'the URL shows, the login in it does not (a secret name)');
  assert.deepEqual(maskedArgs(['--token', 'abc/def+ghi==', '--api-key', 'a:b']), ['--token', '••••hi==', '--api-key', '••••'], 'a one-letter "scheme" is not a scheme');
  assert.deepEqual(maskedArgs(['API_KEY=github:user/repo', 'TOKEN=abc/def+ghi==']), ['API_KEY=github:user/repo', 'TOKEN=••••hi==']);
});

test('mask-paths-0119: a token used as the user name of a source URL is masked under a secret name; elsewhere only a password is', async () => {
  const { maskedArgs } = await import('../src/ui/mask-secrets.js');
  assert.deepEqual(maskedArgs(['--token', 'https://ghp_abcdef123456@github.com/r', 'API_KEY=git+https://ghp_zzz@h/r.git']), ['--token', 'https://••••@github.com/r', 'API_KEY=git+https://••••@h/r.git']);
  assert.deepEqual(maskedArgs(['--api-key', 'https://u:pw@h/r']), ['--api-key', 'https://••••@h/r'], 'a secret name masks the whole login, password included');
  assert.deepEqual(maskedArgs(['--repo', 'https://u:pw@h/r', 'URL=https://u:pw@h/r', '--from', 'https://me@h/r']), ['--repo', 'https://u:••••@h/r', 'URL=https://u:••••@h/r', '--from', 'https://me@h/r'], 'not a secret name: only a password is hidden');
});

test('merge guard: the doing step is bold and its box tinted in the built app.css (agent-like-claude), and README has no unpaired V0115 markers', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.task-item\.is-doing \.text \{ font-weight: 600; \}/);
  assert.match(css, /\.task-item\.is-doing \.checkbox \{ border-color: var\(--accent\); background: color-mix\(in srgb, var\(--accent\) 25%, transparent\); \}/);
  assert.doesNotMatch(readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /<!-- V0115:/);
});

test('class guard: the first-run card shares no class name with the folder-rules card (.fr-n and .fr-chip once collided and crushed the file names)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const mine = new Set([...read('../src/ui/first-run.js').matchAll(/class: '([^']+)'/g)].flatMap((m) => m[1].split(' ')).filter((c) => c.startsWith('fr-')));
  const theirs = new Set([...read('../src/ui/folder-rules-ui.js').matchAll(/fr-[a-z-]+/g)].map((m) => m[0]));
  assert.ok(mine.size >= 8, 'found the first-run classes');
  assert.deepEqual([...mine].filter((c) => theirs.has(c)), []);
});
