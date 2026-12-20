---
piece: lt-integration
role: tech-lead
sha: 0463851c
verdict: PASS
date: 2026-12-20
---

Diff and merge review of claude/lt-integration 9ecc2561..0463851c (tests not re-run by Tech Lead). runDuePass (45f6b177): LT-2's loop kept and E4's intent kept: a run no model finished is ok:false ('stopped' with partial text, else 'failed'), counted toward the three-in-a-row pause; a fallback that answered is ok:true with 'Ran on X; Y failed' first; error-kind messages are no longer taken as the result text; the dropped HEAD block (failed[1]) has no leftover reference. automation.html: Builder C's status row kept, LT-2's 'Ran on' note added as a third case (tr-note, --warn-text). a62fae05: createApp options are the union (lanInterfaces, lanDefaultAlias and computer, readScreen). 7c96eaa6: the three placeCall calls now pass the chooser as the last argument; main.js at 0463851c passes node --check (my lt-c sign-off missed this parse error; a7ca7718 now guards it). 7a565334: the .tr-note rule is in bunny-app-bindings.css, same line as app.css. 0463851c: correct for an engine chat with no model. LOW, existing before this fix, not blocking: openSession only repaints the chip when the chat has a model or a non-Bunny engine, so switching in place from an account-engine chat to a Bunny chat with no model (new, or its first send failed) keeps 'Claude Code (account)'; an unconditional renderPicker() in the else branch closes it.
