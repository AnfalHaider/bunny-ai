---
piece: leftovers-0119
role: tech-lead
sha: 82a4b648
verdict: PASS
date: 2026-12-21
---

Supersedes my CHANGES on fb292494. Diff check of 82a4b648: checkFolder takes freshKnown (default false) and passes it to knownFolders; only setDownloadFolder (the real pick) sets it, so root()/refreshRoot() (placesView, download, cancel, move) keep the 10-minute cache; no other caller passes it. The test now asserts through the injected knownFolders seam ([{fresh:false},{fresh:true}]) on a temp folder; the caller is still matched by source text, which is acceptable for a one-argument call site. The rest as reviewed at fb292494 (Attach dev/ino check, separate key and credit rests, Auto note display name, 'in this reply', connector screenshots to temp). Tests not re-run by Tech Lead (Builder D: 48/48 targeted).
