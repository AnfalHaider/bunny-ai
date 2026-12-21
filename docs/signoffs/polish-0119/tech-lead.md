---
piece: polish-0119
role: tech-lead
sha: 979202bb
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at d1aaee1d (cac5c645). Delta d1aaee1d..979202bb: chat.js, customize.html and e2e/polish-failures.spec.js. My two LOWs are fixed: send(forcedText) sends exactly the given text and leaves the message box, its draft and the pending files alone (an Event passed by a click handler is not a string, so ordinary sends are unchanged); both Continue buttons (short answer and stopped report) use it; the short-answer line is on the latest short answer only. Nit fixed: '<Provider> couldn't load its models. Retry'. N4: a folder that fails /api/folder/check is said so and not added. e2e covers the failure branches of S2, S3, S4 and N3. Merge note: customize.html:208 still calls window.prompt, which ux-audit-0119 replaces with askPath; expect a conflict on that line when the two meet. Tests not run by Tech Lead.
