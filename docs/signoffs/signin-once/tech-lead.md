---
piece: signin-once
role: tech-lead
sha: da6d61e5
verdict: PASS
date: 2026-12-21
---

Read ff327cdf..da6d61e5. keepSessionCookies runs on the panel's partition (persist:bunny-browser) only, never Bunny's own session; it re-sets each session cookie with a 30-day expiry, keeping host-only, domain, path, secure, httpOnly and sameSite; the re-set cookie is no longer a session cookie, so it does not loop; a removed cookie stays removed. clearBrowsingData clears that partition's storage and cache only; it is reached through browser:view, so only Bunny's own window may ask. Settings confirm names what happens and that it cannot be undone; success and failure are both said. Phone access always shows the Will open on / Open on line, and a no-network line; the adapter list shows only with a choice. Nit: in a browser tab the Browser panel heading shows with its group hidden. Keeping session cookies on disk changes what a sign-in leaves on the PC: Security should sign too. Integration: when ux-audit-0119's confirm.js lands, this inline confirm should move to askConfirm. Tests not run by Tech Lead.
