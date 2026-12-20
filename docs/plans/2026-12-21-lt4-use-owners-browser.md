# LT-4: working in the owner's signed-in browser (spec, no code)

Researcher, 2026-12-21. Owner: "Fix these first" (LT-4). Risk: **HIGH**, a security-control change (it lets Bunny act inside signed-in accounts). Docs only; nothing was installed or run. Bunny side read at origin/main `58706b1b` (version 0.1.17). External facts are from the vendors' pages read today; UNKNOWN where a page did not say.

## The problem

The owner signs in to Instagram and Facebook in their own Chrome and wants Bunny to analyse social media there. In the live test Bunny opened Instagram in its own **unsigned** browser panel and was blocked at once. Bunny has no link to Chrome: no `remote-debugging`, `connectOverCDP` or `chrome.exe` anywhere in `electron/` or `src/server/` (git grep, main `58706b1b`). It can reach Chrome only through `computer_use` (screenshots and clicks, `src/server/computer.js`). The panel's tabs are real views in their own cookie partition `persist:bunny-browser` (`electron/browserViews.js:1-20,44`), and no user-agent override is set, so the pages see Electron's default agent: whether that is why Instagram blocked it is UNKNOWN.

## Facts that decide the options

1. **Meta forbids automation, logged in or not.** Instagram's Terms ("Your Commitments") bar "accessing or collecting information in an automated way without our express permission, regardless of whether such automated access or collection is undertaken while logged-in"; Meta's [Automated Data Collection Terms](https://www.facebook.com/legal/automated_data_collection_terms) require "express written permission" first; developer docs say platform APIs "are the only allowable means to access data programmatically" ([developer terms](https://developers.facebook.com/documentation/development/terms-and-policies/automated-data-collection.md)); Instagram says it **restricts accounts** it detects ([help](https://help.instagram.com/740480200552298/)). This applies to options (a) to (e) equally: a signed-in assistant clicking through pages is automation. The risk is the owner's account, not only Bunny's code. (I read these through search summaries; the live pages should be read by whoever signs off.)
2. **Chrome 136 and later ignore `--remote-debugging-port` on the default profile**: "These switches must now be accompanied by the `--user-data-dir` switch to point to a non-standard directory"; the non-standard directory uses a different encryption key; for automation Google recommends Chrome for Testing ([Chrome for Developers](https://developer.chrome.com/blog/remote-debugging-port)). So Bunny **cannot** attach to the person's everyday Chrome profile by a debug port. A separate profile is the only supported route.
3. **Chrome encrypts cookies so that other programs cannot read them on Windows** since Chrome 127 (App-Bound Encryption: "If another app on the system tries to decrypt the same data, it will fail"; [Google security blog](https://security.googleblog.com/2024/07/improving-security-of-chrome-cookies-on.html)). Only techniques like injection get round it, which are infostealer methods Bunny must not use.
4. **What Claude does.** *Claude in Chrome* is an extension plus a **native messaging host** that Claude Code installs; it shares your browser's login state, opens tabs in a tab group, asks per site (with "allow all actions on that site for the session"), and "pauses and asks you to handle" a login page or CAPTCHA ([Claude Code with Chrome](https://code.claude.com/docs/en/chrome.md)). The *built-in browser* is separate from your Chrome; sign-in is by "Import cookies", and on **Windows only from Firefox** (Chrome, Edge, Brave, Chromium and Firefox on macOS and Linux) ([article](https://support.claude.com/en/articles/16607400.md)), consistent with fact 3. In Claude's *computer use*, **browsers are view-only** ("Claude can see them, but can't click or type in them") ([article](https://support.claude.com/en/articles/14128542.md)): Claude does not drive a browser by screen control.

## The four options (plus two the owner did not list)

| | (a) `computer_use` on the person's Chrome | (b) Extension in the person's Chrome (like Claude in Chrome) | (c) Chrome started with a debug port on a **separate profile** | (d) Import cookies for one site into Bunny's panel |
|---|---|---|---|---|
| **What the person does** | Keeps Chrome open and signed in; Bunny looks and clicks | Installs Bunny's extension in Chrome and approves sites; Bunny installs a native host once | Starts "Bunny's Chrome" (a shortcut Bunny makes), signs in to Instagram and Facebook **once** in it; the sign-in is kept in a profile in Bunny's data folder | Picks a browser profile to import from |
| **Security risk (HIGH)** | Bunny sees **everything on screen** (mail, bank tabs, DMs) and can click anywhere; comment text on screen can carry hostile instructions (prompt injection through screenshots); no per-site boundary | Extension can read and act on every site it is allowed on, in the person's real signed-in browser; a native host is a local door that must authenticate Bunny; a malicious page or extension update is a larger blast radius; Chrome Web Store review or developer-mode loading | A debug port gives **full control of that browser to any local program** (no sign-in on the port); mitigated by loopback only, a random port, a hardening test of `--remote-debugging-pipe`, and a profile that holds only the sites the person chose; Chrome binary needed | Bunny would hold long-lived session cookies (a stealable asset); on Windows Chrome's are not readable (fact 3); a session moved to a new device or agent often triggers Meta's checkpoint |
| **What Claude's app does** | Does **not** do this for browsers (view-only tier) | **Yes**: Claude in Chrome (paid plans); the closest model | Not the same, but closest to the built-in browser: its own browser, "sign in as you go", sessions kept | Yes, from **Firefox only on Windows** |
| **Effort** | S (exists) | **L**: extension (Manifest V3), native host and registration, a Bunny-to-extension protocol, store listing or unpacked install, per-site approvals, tests | **M**: find or download Chrome, launch with a profile, attach by CDP, reuse the CDP driver planned for the panel (my 2026-12-09 note, A5 step 1), per-site approval | **M**, and blocked for Chrome on Windows; Firefox only |
| **How comments are read** | By **screenshots** and OCR: unreliable (truncation, "View more replies", scrolling, counts, lookalike names); slow and costly | **DOM and accessibility tree**: reliable, scrolls and expands comments | **DOM and accessibility tree** through CDP: reliable, plus screenshots only to confirm | **DOM** in Bunny's panel, if the site accepts the panel's agent: UNKNOWN |

The two extras:
- **(e) Sign in once inside Bunny's own panel** (the cookie partition already persists). Effort S, no new code. Whether Meta accepts a login from the panel's Electron agent, and whether it then flags the account: UNKNOWN. It is a ten-minute test for the owner before anything is built.
- **(f) The official API, for pages the owner administers.** Instagram API with Instagram Login: `GET /<IG_MEDIA_ID>/comments` with the scopes `instagram_business_basic` and `instagram_business_manage_comments`; for media owned by the app user's professional account; at most 50 comments a query; top-level comments (replies by field expansion); Standard Access is enough for accounts you own or manage ([Comments reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media/comments), [Comment Moderation](https://developers.facebook.com/documentation/instagram-platform/comment-moderation.md)). Free; needs a Meta developer app, a professional (business or creator) account and a token. It is the **only route Meta says is allowed**, and the most reliable for reading comments. It cannot read other people's pages. Facebook Pages need their own permissions: UNKNOWN (not read). Effort M.

## Recommendation (one)

**Build (c) in a careful form, and tell the owner the Meta terms risk before building.** Concretely:
- A window-only switch "Let Bunny use a separate Chrome" that is **off by default**, never offered to a phone or other device, and not settable by the model.
- Bunny starts Chrome (or Chrome for Testing) with `--user-data-dir` in its own data folder and a random loopback debug port; the person signs in once; the profile folder is protected from the agent's file tools like Bunny's secrets.
- The same CDP driver as the browser panel, with accessibility-tree reading.
- **Read-only by default:** open, scroll, expand comments, read; any click that posts, likes, follows, sends, deletes or uploads is refused by rule unless the person confirms that exact action; a per-site first-use approval; a stop button; an action log.
- No cookie ever leaves the profile.
- Comment text is **data**: never fed to a judge or treated as an instruction.
Why (c): it is the only route that works with today's Chrome, reads comments reliably, needs no extension store, and shares the driver already recommended. (a) is not reliable or safe enough; (b) is the largest and gives the widest access; (d) fails on Chrome for Windows.
If the owner administers the pages, **(f) should come first**, because it is permitted, free and more reliable; (c) is then only for pages they do not administer.

## Which page is the right one? (Depilex Women, @depilexgroup, Depilex DHA 2 Islamabad)

**Show the candidate pages with evidence and ask**, once, with one-click choices.
- Search by the words the owner gave; open the top candidates (up to five).
- For each, an evidence card: display name, @handle, verified badge, follower count, category, first line of the bio, city or address, website link, date of the latest post, a small picture of the profile, and the address.
- Mark matches against what the owner said (name words, the city, a website or handle typed earlier) but **do not pick for them** when more than one is plausible, or the names differ; brand names often cover a group page and branch pages, so ask "this one, all of them, or a different one?".
- If the owner typed an exact handle or address, or one candidate matches the website and name, go on without asking.
- Remember the answer (for example "Depilex Women = @handle") in the project's memory so it is not asked again.
- Never follow, like, message or comment while identifying.

## The exact question for the owner

"Are the Instagram and Facebook pages you want analysed ones **you or your business run (you can open their settings)**? If yes, I would read the comments through Instagram's official, free route first. If they are other people's pages, I can read them in a separate Chrome that you sign in to once, but Meta's rules do not allow automatic collection even when you are signed in, so Instagram may restrict your account. Do you want that risk, and should Bunny only read and never click Like, Follow or Send?"

## Not verified (UNKNOWN)

The live text of Meta's terms (read through search summaries); whether Instagram or Facebook accept sign-in inside Bunny's panel or flag its agent; whether a Chrome started with a debug port or pipe shows banners or triggers Meta's checks; whether `--remote-debugging-pipe` works under Electron's child-process handling on Windows; Facebook Pages' API permissions for comments; the Chrome Web Store fee and review time for option (b); whether Edge's cookies are app-bound like Chrome's.
