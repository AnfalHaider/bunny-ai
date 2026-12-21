# Security review: signin-once at da6d61e5

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder B. Owner's request, as relayed: "Sign in once in Bunny".

**Scope.** One commit on ff327cdf (da6d61e5); 6 files, +242 −5.

**Rating: MEDIUM.** It changes how long the browser panel keeps sign-ins, and adds a way to clear them.

**Verdict: PASS.**

## Session cookies kept for 30 days (`keepSessionCookies`)

- **Only the panel's partition.** It's wired in one place, `prepareSession()`, on `session.fromPartition('persist:bunny-browser')`. Bunny's own session (the default session) is never watched; a test checks this.
- **What it touches.** Only a cookie that is added (not removed) and has no expiry. It's set again with the same name, value, path, `secure`, `httpOnly` and `sameSite`, plus an expiry 30 days out.
  - A host-only cookie is set again with no `domain`, so it stays host-only. A domain cookie keeps its domain.
  - **`__Host-` cookies survive correctly**: they're `secure`, host-only and `path=/`, and all three are kept. **`__Secure-` cookies** keep `secure`, and the address is built as `https` when `secure` is set. If Chromium refuses a re-set, the cookie simply stays a session cookie, as before.
- **No loop, and a sign-out stays a sign-out.** The re-set cookie has an expiry, so its own change event is ignored. Removals and cookies that already have an expiry are left alone. Tests cover both.
- **The trade-off.** A site's "until you close the window" sign-in now lasts up to 30 days on disk, like a browser's "continue where you left off".
  - The cookies sit in the partition's own cookie store under Bunny's data folder, encrypted by Chromium's own cookie encryption (DPAPI on Windows), like any browser's.
  - The person can end them all with Clear browsing data.
  - This is a product choice the owner asked for. It isn't a weakness in itself.

## Clear browsing data (`op: 'clearData'`)

- **It clears only the panel.** `clearStorageData()` and `clearCache()` run on the panel's partition only.
- **Only Bunny's own window can ask.** It goes through `browser:view`, whose `senderAllowed(event, isOwn, windowOf)` check runs before any op.
- **A panel page can't trigger it.** Panel pages are sandboxed, with no preload, so they have no bridge.
- **The model can't trigger it either.** Every op the browser pane sends is a fixed string (`rect`, `navigate`, `open`, `close`, `reload`, `closeAll`); only Settings sends `clearData`, after a confirm.

## For the voice-input review

The panel's partition already has its own deny-all handlers (`setPermissionRequestHandler` returns false, `setPermissionCheckHandler` returns false, and the device pickers are refused). A new default-session handler doesn't reach panel pages.

## Checks

- **Tests.** I ran `node --test test/browser-views.test.js test/electron-parses.test.js` at da6d61e5: 22/22 pass. The four SIGN-IN-ONCE tests are included.
- **Not run.** I didn't run the e2e or the real-window script.
- **Note (not blocking).** A partitioned cookie (CHIPS) is re-set without its partition key, so it would be kept unpartitioned. That's rare in sign-in flows, but worth a test later.

## Re-check at 14ef477b (supersedes da6d61e5): PASS

One file of code changed: `src/ui/settings.html`, +3.

- **What changed.** The Browser panel heading and its "Clear browsing data" group are wrapped in `#browser-panel-section`. That section is hidden unless `desk.browserView.send` exists, which is only in the desktop app.
- **It's display only.** The IPC route, its sender check and `clearData` are unchanged from da6d61e5.
- **Tests.** One added e2e check; I didn't run it.

## Re-check at e8682206 (supersedes 14ef477b): FAIL

Two commits: 6febd5d9 and e8682206. They change `browserViews.js`, its test and the real-window script, and answer my CHIPS note.

**The asked question: does the guess only ever extend a cookie's life, never its scope?** Mostly yes, with one gap.

- **Where it's safe.** The re-set keeps the cookie's own scope: host-only stays host-only, and a domain cookie keeps its domain. The `registrableDomain` guess only gates *whether* a `Secure` + `SameSite=None` session cookie is kept. When the guess is too narrow (for example `example.k12.ca.us`, or any suffix missing from its list), the cookie isn't kept. That's safe.
- **Lax and Strict cookies are fine.** Chromium won't set them from a cross-site response, so they can't be an embedded third party's.
- **A cookie with `partitionKey` is never re-set.**

## F1 (blocking): a guess that is too wide turns a partitioned cookie into an unpartitioned one

The test is "the cookie's registrable domain equals a top page's registrable domain". Under a shared-host suffix the heuristic doesn't know, two unrelated sites look like one: `github.io`, `vercel.app`, `netlify.app`, `pages.dev`, `herokuapp.com`, `blogspot.com`, `appspot.com`, `s3.amazonaws.com`.

**What happens.** The person opens `alice.github.io` in the panel. It embeds `tracker.github.io`, which sets a partitioned (CHIPS) session cookie. Electron 45's cookie object doesn't expose `partitionKey`, so that check can't catch it.

The guess is `github.io` for both, so the cookie is re-set through `cookies.set`, which can't carry a partition. It becomes an ordinary cookie for `tracker.github.io`. That embed can now read it on every site, for 30 days. The scope widens, not just the lifetime, which is the thing the partition is there to prevent.

**Required.** Gate on the cookie's own domain, not on the guessed site. Keep a `Secure` + `SameSite=None` session cookie only when a top-level host the panel loaded *domain-matches* the cookie, using the cookie rules:
- the host equals the cookie's domain (leading dot removed); or
- the host ends with `"." + domain`, for a cookie with a Domain attribute.

Then:
- the `tracker.github.io` cookie on `alice.github.io` doesn't match, so it's not kept;
- a sign-in cookie from the top page (`accounts.example.com`, or `.example.com` while on `mail.example.com`) matches, so it's kept.

Chromium already refuses a cookie whose Domain is a public suffix, so no suffix list is needed. Every wrong answer then means "not kept". Add a test with the `alice.github.io` and `tracker.github.io` case.

## Checks

- **Tests.** I ran `node --test test/browser-views.test.js` at e8682206: 22/22 pass.
- **Other parts unchanged.** `clearData`, the sender check and the panel-only wiring are unchanged from 14ef477b.

## Re-check at 7985ccf8 (supersedes e8682206): PASS

- **F1 is fixed, using exactly the rule required.** `registrableDomain` is removed. A `Secure` + `SameSite=None` session cookie is kept only when a top-level host the panel loaded equals the cookie's domain (leading dot removed, lower case), or ends with `"." + domain`. A cookie with `partitionKey` is never re-set.
- **Why this is safe.** Chromium refuses Domain cookies on a public suffix, and nothing is guessed. So a wrong answer can only mean "not kept", and the scope never widens.
- **Tests.** I ran `node --test test/browser-views.test.js` at 7985ccf8: 22/22 pass. They include the sibling case: `foo.github.io` on top doesn't make a `bar.github.io` embed first party.
