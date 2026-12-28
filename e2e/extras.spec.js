import { test, expect } from '@playwright/test';

import {
  resetProfile, connectAnthropic, pickFirstModel, chat, connectAndChat,
} from './helpers.js';

// The last surfaces: charts, speech, updates and suggested memories.

test.beforeEach(async ({ request }) => {
  await resetProfile(request);
});

test('an artifact that is data is drawn as a chart', async ({ page }) => {
  await connectAndChat(page, 'make me a chart');
  await page.locator('.msg.assistant .msg-actions button[data-act="more"]').last().click(); await page.getByRole('menuitem', { name: 'Save as artifact' }).click();
  await expect(page.locator('#artifact-view')).toBeVisible();

  // Replace the artifact with chart data and look again.
  const artifacts = await page.request.get('/api/artifacts').then((r) => r.json());
  await page.request.patch(`/api/artifacts/${artifacts[0].id}`, {
    data: {
      kind: 'markdown',
      content: JSON.stringify({ type: 'bar', title: 'Spending', labels: ['Jan', 'Feb'], values: [10, 24] }),
    },
  });
  await page.reload();
  await page.locator('#rail-toggle').click();
  await page.locator('.wb-tab[data-view="artifacts"]').click(); // the sidebar's Artifacts row opens the page; the side panel is the Workbench's Artifacts tab
  await page.locator('#artifact-list .artifact-row').first().click();

  await expect(page.locator('.artifact-chart svg')).toBeVisible();
  await expect(page.locator('.artifact-chart svg rect')).toHaveCount(2);
  await expect(page.locator('.artifact-chart svg')).toContainText('Spending');
});

test('a reply can be read aloud', async ({ page }) => {
  // A stand-in for the browser's speech, so the test can see that it was
  // asked to speak. The real properties are read-only, so they are replaced.
  await page.addInitScript(() => {
    window.__spoken = [];
    const stub = {
      speak: (utterance) => window.__spoken.push(utterance.text),
      cancel: () => {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true, writable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class { constructor(text) { this.text = text; } },
      configurable: true,
      writable: true,
    });
  });

  await connectAndChat(page, 'read this back to me');
  await page.locator('.msg.assistant .msg-actions button[data-act="read"]').last().click();

  const spoken = await page.evaluate(() => window.__spoken);
  expect(spoken.length).toBe(1);
  expect(spoken[0]).toContain('This is a local test reply');
});

test('voice input: with no speech-to-text provider connected the mic says which one would enable it', async ({ page, request }) => {
  await request.delete('/api/providers/groq').catch(() => {});
  await request.delete('/api/providers/openai').catch(() => {});
  await page.goto('/');
  await expect(page.locator('#voice')).toHaveAttribute('title', /Groq or OpenAI/);
  await page.locator('#voice').click();
  await expect(page.locator('#error')).toContainText(/Groq or OpenAI/);
});

test('voice input: held mic records, the clip goes to the connected provider, the words land in the box', async ({ page, request }) => {
  await request.post('/api/providers/groq/connect', { data: { apiKey: 'gsk_1234567890abcdef' } });
  await page.addInitScript(() => {
    // an invented microphone and recorder: no real audio is used or saved
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() { window.__micStopped = true; } }] });
    window.MediaRecorder = class { static isTypeSupported() { return true; } constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; } start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['invented clip'], { type: 'audio/webm' }) }); this.onstop?.(); } };
  });
  await page.goto('/');
  const mic = page.locator('#voice');
  await mic.dispatchEvent('pointerdown');
  await expect(page.locator('#composer')).toHaveClass(/is-talking/);
  await page.waitForTimeout(600);
  await mic.dispatchEvent('pointerup');
  await expect(page.locator('#input')).toHaveValue('this is a test transcript');
  expect(await page.evaluate(() => window.__micStopped)).toBe(true); // the mic is let go as soon as the button is
  await request.delete('/api/providers/groq').catch(() => {});
});

test('the version is shown, and a newer GitHub release is reported', async ({ page, request }) => {
  // A stand-in for GitHub's latest-release answer, so the test does not need the internet.
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ tag_name: 'v99.0.0', html_url: 'https://github.com/x/y/releases/tag/v99.0.0', body: 'Big news' }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await request.put('/api/settings', { data: { updateUrl: `http://127.0.0.1:${server.address().port}/releases/latest` } });
    await page.goto('/src/ui/settings.html');
    await expect(page.locator('#version')).toContainText(/\d+\.\d+\.\d+/);
    await page.locator('#check-update').click();
    await expect(page.locator('#update-note')).toContainText('Version 99.0.0 is available.');
  } finally {
    await request.put('/api/settings', { data: { updateUrl: null } });
    await new Promise((r) => server.close(r));
  }
});

test('an update source that cannot be reached is reported honestly', async ({ page, request }) => {
  await request.put('/api/settings', { data: { updateUrl: 'http://127.0.0.1:9/releases/latest' } });
  await page.goto('/src/ui/settings.html');
  await page.locator('#check-update').click();
  await expect(page.locator('#update-note')).toContainText(/could not be reached|answered/i);
  await request.put('/api/settings', { data: { updateUrl: null } });
});

test('a chat can suggest a memory, and it is kept only when accepted', async ({ page }) => {
  await connectAnthropic(page);
  await page.goto('/');
  await pickFirstModel(page);
  await page.locator('#input').fill('remember that I work in Lisbon');
  await page.locator('#send').click();

  // The chat exists once the reply is in.
  await expect(page.locator('.msg.user .body')).toHaveText('remember that I work in Lisbon');
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });

  const sessionId = new URL(page.url()).searchParams.get('s');
  expect(sessionId).toBeTruthy();
  await page.goto(`/src/ui/settings.html?embed=1&section=bunny&s=${sessionId}`); // R7: the memory list is in Settings, Memory

  const suggestions = page.locator('#memory-suggestions');
  await expect(suggestions).toContainText('I work in Lisbon');

  // Nothing is remembered until it is accepted.
  await expect(page.locator('#memory-list')).not.toContainText('Lisbon');
  await suggestions.getByRole('button', { name: 'Remember' }).first().click();
  await expect(page.locator('#memory-list')).toContainText('Lisbon');
});

for (const [name, message] of [['NotAllowedError', /Allow it in Windows privacy settings/], ['NotFoundError', /No microphone was found/], ['NotReadableError', /in use by another program/]]) {
  test(`voice input: ${name} says the reason, never a bare "Listening failed."`, async ({ page, request }) => {
    await request.post('/api/providers/groq/connect', { data: { apiKey: 'gsk_1234567890abcdef' } });
    await page.addInitScript((n) => { navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error('x'), { name: n }); }; window.MediaRecorder = class { static isTypeSupported() { return true; } }; }, name);
    await page.goto('/');
    await page.locator('#voice').dispatchEvent('pointerdown');
    await expect(page.locator('#error')).toContainText(message);
    await expect(page.locator('#error')).not.toContainText('Listening failed');
    await request.delete('/api/providers/groq').catch(() => {});
  });
}

test('voice input: the window losing focus while the mic is held stops the recording, lets the mic go and sends nothing', async ({ page, request }) => {
  await request.post('/api/providers/groq/connect', { data: { apiKey: 'gsk_1234567890abcdef' } });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() { window.__micStopped = true; } }] });
    window.MediaRecorder = class { static isTypeSupported() { return true; } constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; } start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['invented clip'], { type: 'audio/webm' }) }); this.onstop?.(); } };
  });
  const sent = [];
  await page.route('**/api/voice/transcribe', (r) => { sent.push(1); return r.fulfill({ json: { text: 'should not arrive' } }); });
  await page.goto('/');
  await page.locator('#voice').dispatchEvent('pointerdown');
  await expect(page.locator('#composer')).toHaveClass(/is-talking/);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('#composer')).not.toHaveClass(/is-talking/);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__micStopped)).toBe(true);
  expect(sent).toEqual([]);
  await expect(page.locator('#input')).toHaveValue('');
  await request.delete('/api/providers/groq').catch(() => {});
});
