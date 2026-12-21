# Security review: voice-input at 38dd3892

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder C.

**Scope.** voice-input from ff327cdf; 11 files, +377 −43. This supersedes the requests at 23baab99 and 03f7abdc.

**Rating: HIGH.** It's a security control: the permission rule for the shared default session. The owner's go is asked for and not given yet. This review only gets the piece ready.

**Verdict: FAIL.** There is one blocking finding (F1). It's a small fix in `chat.js`. The permission rule and the transcription route pass.

## The permission rule (`electron/media-permission.js`, wired in `main.js`)

There is one request handler and one check handler, on `session.defaultSession`.

- **What it allows.** It returns true only for `permission === 'media'` with audio only: the request must carry `mediaTypes` of exactly `['audio']`, and the check must carry `mediaType === 'audio'`. Both conditions below must also hold:
  - **One of Bunny's own pages.** The address must be same-origin and one of the five fixed paths in `OWN_PAGE_PATHS`. That's an allow-list, never a prefix. The request handler uses `details.requestingUrl`, which is the frame's own address, so an artifact iframe at `/api/artifacts/<id>/raw` is refused even inside the main window. The check handler's fallback is `requestingOrigin`, whose path is `/`. That isn't on the list, so the fallback fails closed.
  - **A Bunny window.** `windowOf(contents)` must return a window whose own `webContents` is the requester.
- **What it refuses.** Video, audio with video, an unknown media type, and every other permission. The Quick ask bar (a `file:` page), artifact windows and other origins are refused too.
- **Panel views.** They're refused by `windowOf`. They also never reach this session: the browser panel's own partition keeps its own deny-all request and check handlers and refuses device pickers (`browserViews.js` `prepareSession`). No extra handler is needed there.
- **The Quick ask bar's handler is gone.** It was set on the shared default session (`quick-ask.js:94`), so once the bar opened, the main window was refused everything. Before the bar opened there was no handler at all, so Electron granted every permission. The new rule closes both.
- **Tests** cover all of the above (`test/media-permission.test.js`, 4/4).

## The transcription route (`/api/voice`, `/api/voice/transcribe`, `src/server/transcribe.js`)

- **Only Bunny's own window on this PC can use it.**
  - The request guard (`app.js:841`) runs before these routes (`:874`).
  - A paired device or remote request gets a 403 on POST, and `{ available: false }` on GET.
- **The provider address can't be steered.** The provider is the first connected `groq`, then `openai`, from the registry. The address is that provider's stored `baseUrl` (set in Providers) or its default. The request body supplies only `audio`, `mime` and `language`:
  - `mime` must be one of six audio types;
  - `language` is two letters or nothing;
  - nothing in the body names an address or a provider.
- **The key never reaches the page or the logs.**
  - The key is read with `providerKey()` and used only in the `authorization` header of the outgoing request.
  - Responses carry `{ text, provider: <name> }` or a fixed plain message. Provider error bodies are not passed through; only the status picks the message.
  - Nothing is logged.
- **Nothing is written to disk.** The body is capped at 10 MB, and the decoded clip at 6 MB. The clip lives in memory for the request only. A test checks that the data folder is unchanged.
- **The audio goes only to the person's own connected provider,** with their own stored key.

## F1 (blocking): the microphone keeps recording when the window loses focus

`bindPushToTalk` stops on `pointerup`, `pointerleave` and `keyup`, and the 120 s cap stops it too. There's no stop on the window losing focus, on a hidden page, or on `pointercancel`.

**What happens.** Someone holds Space on the mic button and switches window with Alt+Tab or Win. The `keyup` goes to the other window, so the mic stays open for up to 2 minutes while they're elsewhere. Then the clip is sent to the provider, and the words are put in the message box. A touch press that the system cancels (`pointercancel`) leaves it open the same way. The "Listening" status shows, but only in a window the person has just left.

**Required.** Stop recording on each of:
- `window` `blur`;
- `document` `visibilitychange` when hidden;
- the mic button's `pointercancel`.

For example:
- `window.addEventListener('blur', stopVoiceInput)`;
- `document.addEventListener('visibilitychange', () => { if (document.hidden) stopVoiceInput(); })`;
- `mic.addEventListener('pointercancel', stopVoiceInput)`.

Add a unit or e2e check that a `blur` while recording stops it.

## N1 (not a security issue; please check before release): other permissions the main window uses are now refused

The page uses:
- `navigator.clipboard.writeText` (the copy buttons, `chat.js:321`, settings);
- `new Notification(...)` (agent, schedule and waiting notices);
- `requestFullscreen` (`chat.js:3725`).

In Electron these go through the same handler (`clipboard-sanitized-write`, `notifications`, `fullscreen`), which now refuses them. The copy buttons, notifications and full screen may stop working in the desktop window. This was already true after the Quick ask bar opened.

Please confirm it in the real window. If they're broken, I'd accept allowing exactly those three, only for Bunny's own pages in a Bunny window, by the same two conditions as the microphone. Never `openExternal`, camera, screen, location or devices.

## N2

The route's device refusal (403 on POST, `available: false` on GET) has no test. Please add one.

## Checks

- **Tests.** I ran `node --test test/media-permission.test.js test/voice-input.test.js test/electron-parses.test.js` at 38dd3892: 11/11 pass.
- **Not run.** I didn't run the e2e or `w0121-voice-permission.mjs`.

## Re-check at 224c4234 (supersedes 38dd3892): FAIL

One commit: 224c4234. It changes `media-permission.js`, its test and the real-window script.

- **N1 is done.** `permissionAllowed` first requires a Bunny window and one of Bunny's own pages. Only then does it allow:
  - `media` with audio only;
  - `notifications`, `fullscreen` and `clipboard-sanitized-write` (`OWN_PAGE_PERMISSIONS`).

  This holds in both the request and the check handler. Everything else is refused, including `clipboard-read`, camera, screen, location, midi and `openExternal`. The bar, artifacts, other origins and panel views get nothing. It's exactly the set I said I'd accept, and a test covers it.
- **F1 is still open.** `src/ui/chat.js` is unchanged since 38dd3892. The mic still stops only on `pointerup`, `pointerleave`, `keyup` and the 120 s cap. Nothing stops it on window `blur`, on `visibilitychange` when hidden, or on `pointercancel`. The required fix and its test are as written above.
- **N2 is still open:** there's no test for the device 403.
- **Checks.** I ran `node --test test/media-permission.test.js test/voice-input.test.js` at 224c4234: 10/10 pass.

## Re-check at 2df81407 (supersedes 224c4234): PASS

Two commits: b73054e0 and 2df81407 (the second only drops `--use-fake-ui-for-media-stream` from the test script).

- **F1 is fixed.** `stopVoiceInput(true)` runs on window `blur`, on `visibilitychange` when hidden, and on the mic's `pointercancel`. It stops the recorder and marks the clip as dropped, and `finishVoiceInput` then releases the mic and returns before anything is sent. Two cases:
  - A blur while the microphone prompt is still pending sets `held = false`, so the stream is released as soon as it arrives.
  - A normal release still sends, as before.

  There's an e2e test for this.
- **N2 is done.** `test/voice-device.test.js` covers a `chats` device and an `everything` device: both get a 403 on `/api/voice/transcribe`, and nothing is sent to a provider.
- **The permission rule is unchanged from 224c4234,** which I accepted.
- **Tests.** I ran `node --test test/media-permission.test.js test/voice-input.test.js test/voice-device.test.js` at 2df81407: 12/12 pass. I didn't run the e2e or real-window scripts; QA reports 9/9 in the real window at 224c4234.
- **Still needed.** This is HIGH, because the permission rule is a security control. The owner's go is still needed before it moves.
