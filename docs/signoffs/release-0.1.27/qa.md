---
piece: release-0.1.27
role: qa
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

QA sign-off for release 0.1.27, signed sha dc536ed1 (the sha the Chief and Design name). Date 2026-12-31. Invented profiles only (temporary data folders and copies of an invented profile, a scripted stand-in model); the owner's installed Bunny, its data folder and Ollama were not touched. No account button was pressed. Nothing was pushed or deleted by QA.

VERDICT: PASS, for exactly what is listed under "Checked" and nothing more. The packaged 0.1.27 app has NOT been run by QA yet (the light check of it comes after this sign-off and will be reported separately).

Gate (reported by the Chief, from Tech Lead): 13/13 at dc536ed1. QA did not run the gate.

## Checked: the waiting line (a second message sent while the first reply runs), real Bunny window
Method: Playwright starts the real Electron window from source (the way the gate's own window checks do), one fresh invented profile per trial, a scripted stand-in model, nothing loosened, no screen control. Both messages are typed and sent through the real message box.
- On 3b05b70a (0.1.26), the recipe Builder F described (Best pick on, three models, both replies take a step, message 2 typed 2 s into reply 1): a RED NOTICE "Cannot read properties of null (reading 'querySelectorAll')" in 32 of 32 trials; reply 2's closing line missing from the page until the chat is reopened; sent twice 0 of 32 (always 2 POSTs, 200/200, 2 user messages, 2 artifacts, box empty). A first set of 75 trials with other timing was exact 75/75 and says nothing about this fault.
- On 4c35be54 (no file under src changed to dc536ed1 per the Chief; QA read the 4c35be54..867ce1e3 diff: 0 files under src): 
  - the recipe with only the three models, phone width: 10/10 clean (exactly 2 POSTs 200/200, no red notice, empty box, 2 user messages, 2 artifacts, reply 2's closing line on the page without reopening 10/10);
  - the recipe in three variants (phone 10, desktop 5, phone with a 2 s wait before the closing line 5): 20/20 clean;
  - the 75-trial set: 75/75 exact (fast and slow, with and without a step, artifact or no artifact in reply 2, five trials with the reply stream of message 2 cut after its first chunk, /help typed during reply 1 with a step 5/5, during reply 2 5/5).
  Total 105/105 at 4c35be54. Logs kept in the Lab (results/perf-0127: part-queue-1c-fix-4c35be54, part-queue-1b-fix-4c35be54, part-queue-fix-4c35be54, each .json and .log).
- Diff 4c35be54..dc536ed1 read by QA (git diff, read-only): README, the pictures list, the 0.1.27 notes, two e2e specs (folder menu, pictures), package.json and package-lock.json; 0 files under src. So the product code at dc536ed1 equals 4c35be54 and the window results apply to it. The version and lock-file contents were not read.
- Before changing anything for 0.1.27, QA measured 0.1.26 as a baseline (start, latency, a 1,000-message chat, a 100-step job, memory, request size, install size): results/perf-0127/BASELINE-0.1.26.md.

## NOT checked
- /help typed before a permission step: in the real window the permission card never appeared in QA's setup, so nothing was tested there. Left to the e2e tests; not checked in a real window.
- A second message with TWO providers and several real choices, a model that really fails (provider error), a cloud provider over the internet: only loopback models (127.0.0.1 and 127.0.0.2) were used, so the resend branches of a real cloud model are not covered.
- The packaged 0.1.27 app (start, version, old profile, update test, the recipe through the exe): not run yet.
- The real window's look, spelling suggestions, paste, the calm switch, a formula in the light theme, the panel drawing, the model list at phone width (owner's hands; plan in the Lab); the Windows Sandbox update test (needs the owner's yes); the full walk of every page at every width and theme; long chats with steps, pictures and code; hours of use.
- The version and lock-file change between the checked sha and dc536ed1 was not read by QA.

## Known faults left in 0.1.27
Known and left in 0.1.27 (reported by the Chief of Staff, confirmed by Tech Lead by reading the code, not tested by QA): if a file is too large, for example a picture over about 3 MB, or can't be read, the person's words and the file disappear from the page. If Bunny may use another model, that model then answers the earlier messages in the chat without the new one. 0.1.26 does this too. The repair is planned for 0.1.28.
