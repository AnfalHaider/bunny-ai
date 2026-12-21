---
piece: release-0.1.19
role: qa
sha: 4e1fa6d8
verdict: PASS
date: 2026-12-21
---

# QA sign-off: release 0.1.19

Signed at claude/release-0119 @ 4e1fa6d8 = 1af00d6f + docs-only merge of main (bb83e5f5) + one docs commit. `git diff --name-only 1af00d6f 4e1fa6d8` lists no path outside docs/, so the code is identical to 1af00d6f, where the checks below ran.

## Evidence (real Electron window, invented profile, BUNNY_FAKE_UPSTREAM=1, temp user-data-dir; run at 1af00d6f)

- w0121-dialogs PASS: Attach cancel closes the dialog; Attach pick shows the invented-note.txt chip; Choose folder cancel leaves "No folder"; pick sets "invented-project".
- w0121-welcome-folder PASS: welcome card "Choose a folder" opens the dialog; cancel is a no-op; pick sets the chip; no console errors.
- w0121-dialog-order PASS 5/5 (one window and a fresh window).
- w0121-saveas PASS: cancel is a no-op; pick writes a byte-identical copy (22 bytes) and shows "Saved.".
- w0121-voice PASS: V1 no provider; V2 records while held and the words land in the box; V3 a browser-panel page asks for the mic.
- w0121-cookie PASS: persistent cookie survives a restart and is sent back; session-only cookie also survives (intended signin-once, 30 days).
- w0121-voice-quickask PASS 5/5: mic works in the main window after the Quick ask bar opened and closed; bar and panel pages refused mic, camera, notifications.
- Earlier at 2a1aee88 / 2501f53c: page walk 16/16 PASS (25 views, light and dark, 8 widths, guard on); folder-card walk 12/12 PASS.
- Release gate (Chief of Staff's run on 1af00d6f): 13/13, 754 e2e passed, 0 failed.

Results: text files C:/bunny-pictures/out/qa21/o8-f1-*.txt on the QA machine. No screen or dialog captures kept (native dialogs open in the owner's real folders).

## UNKNOWN (not covered; none blocks the release)

- The new Quick ask cards: no real-window script; covered only by the quick-ask specs in the gate.
- The real upstream transcription call (fake mode substitutes a test transcript).
- A real notification popup.
- Q2-23: a browser-panel tab left open across a restart.
- The S-1 and D1 screens in a real Electron window.
- The live-test sets under docs/live-tests/ have not run yet; they run on the installed 0.1.19 and are scored afterwards.

## Minor, not blocking

- Install button on the Desktop app settings page at 375 px has low contrast.
