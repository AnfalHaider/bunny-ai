---
piece: voice-input
role: tech-lead
sha: 2df81407
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 224c4234 (bdf2652e). Delta 224c4234..2df81407 (b73054e0, 2df81407): Security F1: stopVoiceInput(true) on window blur, document hidden and pointercancel marks the recording discarded; finishVoiceInput drops the chunks and sends nothing; if this happens while the mic is still being opened, held=false makes startVoiceInput release it. pointerup and pointerleave still stop and send. e2e: blur stops, releases the mic and sends nothing. N2: test/voice-device.test.js, a paired device at chats or everything gets 403 on /api/voice/transcribe and no provider is called. The real-window script drops --use-fake-ui-for-media-stream so Bunny's own handler decides (refusals can be tested); still for QA to run. Tests not run by Tech Lead.
