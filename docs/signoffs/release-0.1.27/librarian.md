---
piece: release-0.1.27
role: librarian
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

Librarian, 2026-12-31. PASS for 0.1.27 at dc536ed1.

Checked by reading (git show dc536ed1 on the README and the 0.1.27 release notes), not run:
- README.md "New in v0.1.27" (lines 349-351) and the 0.1.27 release notes: plain words; version 0.1.27 (package.json line 4, README lines 28 and 349); no local paths, account names or email.
- Memory check: no memory facts in these files.
- Commit 45bd274d is in dc536ed1 (ancestor check). Its message: a fault in the page, or a broken connection to Bunny, no longer resends a posted message; a provider fault moves to another model; an offline message waits for the network.
- e2e/broken-reply.spec.js is in dc536ed1 (two tests). Tests not run by me; the result is the Chief's report that they passed.

Remark on "never": the README says a fault on the page or a broken connection to Bunny never sends a posted message a second time. Accepted as written for 0.1.27 (the Chief's reading, agreed here). Not covered by this claim: user-started retries in src/ui/chat.js ("Try again", "Save and resend"), which are the user's own action. For 0.1.28 use the stricter wording "no longer sends your message a second time by itself".

Not run by me: the gate, the packaged app, a real window.
