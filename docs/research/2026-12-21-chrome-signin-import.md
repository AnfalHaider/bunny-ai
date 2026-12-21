# Can Bunny import the owner's Chrome sign-ins? (read-only research, 2026-12-21)

Question (owner, via Chief of Staff, 2026-12-21): "can i import my browsing data from my chrome to bunny browser so i doesn't have to ask for signin again and again, through some settings??"
Method: official pages read with curl on 2026-12-21; search summaries marked (summary). Anything not confirmed is UNKNOWN. Nothing installed, nothing run, the real profile never touched.

## Short answer
No, not from Chrome on Windows, not as a plain "Import" button for an app that is not Chrome. Chrome locks its cookies to Chrome itself. What works: **sign in once inside Bunny's own browser panel, which already keeps its sign-ins between runs.** Optional second step: a narrow "bring over chosen sites" route, built later.

## 1. Can a desktop app import Chrome's cookies on Windows today?
- Since Chrome 127 (July 2024) cookies on Windows are App-Bound Encrypted (marked `v20`). The key is tied to Chrome's identity by a privileged service; "If another app on the system tries to decrypt the same data, it will fail." Old method (read the cookie file, unlock with the user's DPAPI key) no longer works for new cookies. Source: Chrome Security Team, https://security.googleblog.com/2024/07/improving-security-of-chrome-cookies-on.html (read 2026-12-21).
- Google says malware must "gain system privileges, or inject code into Chrome" to get around it; it is meant to draw "a clear line" for what other apps may do. Same source. So a normal, non-elevated app like Bunny has **no supported way** to read them. Bypasses exist (elevated/SYSTEM, COM hijack, code injection) and are what infostealers use (Unit 42, Elastic, CyberArk: search summary). Building any of them into Bunny would look like malware to antivirus and is not recommended.
- Chrome 136+ ignores `--remote-debugging-port` on the default profile, because attackers used it to steal cookies after app-bound encryption arrived; it now needs `--user-data-dir`. Source: https://developer.chrome.com/blog/remote-debugging-port.md (read 2026-12-21). So Bunny cannot attach to the owner's everyday Chrome either.
- An admin policy `ApplicationBoundEncryptionEnabled` can turn it off (Google blog above), but turning off a protection on the owner's Chrome is a security weakening: not recommended.
- What others do:
  - **Claude desktop's built-in browser**: "Import cookies", site by site, every site pre-ticked and the owner can untick; banking, email and sign-in sites are labelled and listed first. Import is from "Chrome, Edge, Brave, Chromium, and Firefox on macOS and Linux (beta), and from Firefox on Windows". On Team/Enterprise an owner can switch it off. Otherwise: "You can still sign in to sites directly in the built-in browser." Source: https://support.claude.com/en/articles/16607400-use-the-built-in-browser-in-claude-cowork.md (read 2026-12-21). So even Claude cannot import Chrome on Windows.
  - **yt-dlp, browser-cookie3 and similar tools**: Chrome on Windows broke them; the usual advice is `--cookies-from-browser firefox` (summary: dev.to "6 ways to get YouTube cookies for yt-dlp in 2026", GitHub issues). Firefox is the one browser whose cookie file other apps can still read (summary).
  - **Playwright / Puppeteer**: no import; they use their own profile folder (persistent context) that you sign in to once. I found no page that says otherwise. (summary only; UNKNOWN on exact docs wording, read the Playwright "persistent context" page before quoting.)
  - **Edge / Arc / Brave importing Chrome**: browsers import from each other through their own routes. Whether Edge reads Chrome v20 cookies is UNKNOWN. A browser shipped by Microsoft/Google/The Browser Company is not "a normal app" and its method may not be open to Bunny.

## 2. Alternatives
| Option | What the owner does | Works on Windows Chrome? | Effort | Risk |
|---|---|---|---|---|
| A. Sign in once inside Bunny's panel | Sign in to each site once; stays signed in | Yes, no Chrome involved | None (exists) | Lowest: cookies stay in Bunny's own profile |
| B. Import from Firefox (Claude's route) | Pick sites, click Import | Only if the owner also uses Firefox | Medium | Medium: reads Firefox's cookie file, owner picks sites |
| C. Chrome extension that hands over cookies for chosen domains | Install extension, tick domains | Yes: `chrome.cookies.getAll` works for hosts the extension has permission for, including HttpOnly ones (https://developer.chrome.com/docs/extensions/reference/api/cookies.md). It needs the `cookies` permission plus host permissions. | Large: extension, native-messaging link to Bunny (https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging.md), store review or "load unpacked" warning | HIGH: an extension with cookie permission is the same power an infostealer wants; a supply-chain or update compromise exposes everything. Chrome Web Store review time/fee: UNKNOWN |
| D. Separate Chrome profile driven over CDP | Sign in once in that separate Chrome window | Yes (needs `--user-data-dir`) | Medium | HIGH (a debug port is the thing attackers abuse); see LT-4 spec `docs/plans/2026-12-21-lt4-use-owners-browser.md` on `claude/lt4-chrome-spec`. Also still a second sign-in, so it does not answer "stop asking me to sign in" |

### Does Bunny's panel keep sign-ins today? (read-only, origin/main 58706b1b era)
Yes, by design: `electron/browserViews.js:44` `export const PARTITION = 'persist:bunny-browser'`; the `persist:` prefix means Electron stores cookies on disk in the app's user-data, so they survive restarts (header comment lines 3-5: "keeps its cookies in a partition of its own"). The panel pages share nothing with Bunny's own pages. The hidden compare windows use a throw-away in-memory partition (`browserViews.js:282`), so they do not see the sign-ins. No cookie import code and no Chrome/CDP code exists in `electron/` or `src/server/` (grep for cookie in electron/ found only comments). Not verified by running the app (would touch the profile). UNKNOWN: whether a given site (Instagram, Facebook, Google) accepts sign-in from Electron's browser or flags it; Google is known to block sign-in in embedded browsers for some flows (summary only, UNKNOWN for this build).

## 3. Risks
- Cookies are credentials: a session cookie is "logged in as the owner" with no password or second factor. A stolen store exposes every signed-in site (email, banking, Meta pages, GitHub, cloud consoles). This is why Chrome added app-bound encryption.
- Limits, if anything is stored or imported:
  - Chosen domains only, never "everything"; sites pre-ticked is Claude's choice, safer: all unticked, banking/email/sign-in providers listed with a warning or blocked outright.
  - Off by default, one clear "Sign out of everything / clear browsing data" button (Electron `session.clearStorageData` on the partition).
  - Encrypted at rest: Electron's `safeStorage` (DPAPI on Windows) protects against another PC user, **not** against malware running as the owner (same limit Chrome's own DPAPI era had). Say so honestly in the screen.
  - The partition folder protected from Bunny's own file tools (same rule proposed in the LT-4 spec); no cookie ever put in a prompt, a log or a remote device reply.
  - Remote devices (phone) never see or trigger import.
- Prompt injection: a page that is signed in can show text aimed at the model; the more sites are signed in, the more a hijacked page can do. Keep the panel read-only by default for signed-in sites and confirm sends/posts (see LT-4 spec).
- Meta: Meta's terms bar automated collection (scraping) even when logged in without written permission; platform APIs are the permitted route (summary of Meta Terms of Service and Platform Terms; read the live pages before quoting, UNKNOWN exact current wording). Instagram can restrict an account for it. Importing the owner's Chrome login does not change this; it only makes automation look like the owner. The official Instagram API (own/managed pages) is the allowed route; see LT-4 spec.
- Importing from Firefox or by extension touches other apps' data: it is the owner's data, but it is a read of another program's credential store, so it needs the owner's explicit go per site.

## 4. Recommendation (plain words)
1. **Today, no work:** tell the owner Chrome's sign-ins cannot be copied into Bunny on Windows, by Chrome's own design (July 2024), and that Claude's app has the same limit. Sign in once in Bunny's panel; it stays signed in after restarts because the panel keeps its own cookie store. Confirm with a ten-minute test on an invented profile (`BUNNY_DATA_DIR`) and a throw-away account, not the owner's real data.
2. **If the owner wants a button anyway:** build Claude's route in a smaller form: "Import from Firefox", site by site, all unticked, banking/email/sign-in sites blocked or loudly warned, off by default, plus "Clear all sign-ins". Only useful if the owner has Firefox signed in, so ask first (UNKNOWN: does the owner use Firefox?).
3. **Do not build:** a Chrome cookie decryptor (elevation, COM, injection), turning off app-bound encryption, or an always-on cookie extension. They copy the infostealer playbook.
4. For Instagram/Facebook analysis of pages the owner runs: use the official API first, the browser second (LT-4 spec).

Risk level: **HIGH** (credentials; a security-control change; owner's go needed before any import code). Option 1 alone is LOW (no change).

Owner question (one): "Chrome does not let other programs copy its sign-ins on Windows, so I can't import them. Do you want to (a) sign in once inside Bunny and let it remember, which needs nothing built, or (b) also have a Firefox import button, if you use Firefox?"

## UNKNOWN list
Exact current Meta terms wording; whether Edge/Arc can read Chrome v20 cookies; Playwright docs wording; whether Meta/Google accept sign-in in Bunny's panel; Chrome Web Store fee and review time; whether the owner uses Firefox.

---

# Addition (2026-12-21): "can't we use Playwright or something to use my Chrome?"
Owner, typed in the Chief of Staff's chat 2026-12-21. Adds to the above; supersedes nothing.

## Confirmed: Chrome 136+ and the everyday profile
Chrome's own post (https://developer.chrome.com/blog/remote-debugging-port.md, read 2026-12-21): "from Chrome 136 ... `--remote-debugging-port` and `--remote-debugging-pipe` ... will no longer be respected if attempting to debug the default Chrome data directory. These switches must now be accompanied by the `--user-data-dir` switch to point to a non-standard directory. A non-standard data directory uses a different encryption key." For automation Google recommends Chrome for Testing. Reason given: attackers used the debug port to steal cookies after app-bound encryption arrived. Playwright's docs reportedly also warn that automating Chrome's default profile is unsupported (search summary; read https://playwright.dev/docs/api/class-browsertype before quoting; UNKNOWN exact words).
Consequence: the owner's cookies in the everyday profile cannot be reached by any debug-port tool, and a "different encryption key" means copying the everyday profile folder into a new one will not carry the sign-ins either (inference from the sentence above; UNKNOWN until tested).

## Comparison (Windows, current Chrome)
| | (a) connectOverCDP to everyday Chrome | (b) Playwright + dedicated Chrome profile (`launchPersistentContext`, `channel: 'chrome'`) | (c) Extension bridge (like Claude in Chrome) | (d) Playwright's bundled Chromium |
|---|---|---|---|---|
| Uses owner's existing sign-ins? | **No.** Refused since Chrome 136 unless the owner starts Chrome with a separate `--user-data-dir`, which is then not the everyday profile | **No** at first. Empty profile; owner signs in once, then yes, for that profile | **Yes**: runs inside the everyday profile, with its logins and tabs (Claude in Chrome shares login, see LT-4 spec facts) | **No.** Blank profile; sign in once |
| Does the sign-in last? | n/a | Cookies are stored on disk in that folder, so they last until each site expires them or the owner clears them, like the panel's `persist:` partition. Sites that flag automation (`--enable-automation`, `navigator.webdriver`) may ask again or block: UNKNOWN for Google/Meta | As long as the owner stays signed in in Chrome | Same as (b) |
| Owner setup | Quit Chrome, restart it from a special shortcut with a debug flag and a new folder | One window opens; sign in to each site once. Chrome must be installed (`channel: 'chrome'` uses the owner's Chrome, no download) | Install the extension in Chrome (Web Store or "load unpacked" with a warning), approve a native-messaging helper registered under `HKCU\Software\Google\Chrome\NativeMessagingHosts\` (https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging.md), approve per site | None visible, but a hidden download of the browser |
| Adds to Bunny's install | `playwright-core` ~14 MB unpacked (npm registry, `unpackedSize` 14,151,675 bytes, read 2026-12-21) or `puppeteer-core` ~6.7 MB (6,655,041); no browser download | Same library, plus nothing else if Chrome is present. If Chrome is missing: UNKNOWN (fall back to Edge: `channel: 'msedge'`, not checked) | Extension (small) + a native helper exe/script for the link; no big library. Dependencies: Chrome installed | Library + the browser itself in `%USERPROFILE%\AppData\Local\ms-playwright`. Sizes in sources conflict (~115 MB to ~280 MB for Chromium; headed plus headless shell since v1.49 about doubles it; search summary). **UNKNOWN exact Windows size**; measure with `playwright install` on a scratch folder before deciding. Also ships its own Chromium security updates: Bunny would own patching, and Electron already ships one Chromium |
| Security risk | HIGH: debug port on the owner's real browser is the attack Google closed | HIGH-MEDIUM: debug port/pipe on a profile that holds only what the owner signs into; loopback only, random port, pipe preferred (see LT-4 spec). Cookies are encrypted with that profile's own key | HIGH: sees every site in the everyday profile, cookies API, all tabs; one hijacked page or compromised update = everything. Needs per-site approval, pause at login, read-only mode, as Claude does | LOW-MEDIUM: nothing of the owner's inside; risk is only what the owner signs into it; stale Chromium if not updated |
| Fit with the owner's wish ("use my Chrome, no more sign-ins") | Not possible | Closest feasible: one sign-in per site, ever | Only route that truly uses the existing sign-ins; biggest build | Pointless: Bunny's own panel (Electron) already does this with zero extra size |

Not done: I did not install or run any of these, so nothing here is measured. Install sizes are from the npm registry or search summaries.

## One recommendation
Do **not** chase the owner's everyday Chrome with Playwright. Use what Bunny already has (the panel's persistent sign-in), and if the owner needs real Chrome for sites that reject Electron, add **(b)** later as the LT-4 option: a dedicated Chrome profile in Bunny's data folder, one sign-in per site, `channel: 'chrome'` so nothing big is downloaded, read-only by default, off by default, with a "forget all" button. Skip (d) (adds size, nothing gained over the panel) and treat (c) as a separate, bigger project that needs the owner's go and Security's sign-off. Risk: (b) HIGH (security control, owner's go needed); the "do nothing, sign in in the panel" step stays LOW.

Added UNKNOWNs: exact Playwright docs wording on the default profile; real Windows size of Playwright's Chromium; whether Google/Meta sign-in works in an automation-flagged Chrome; whether copying the everyday profile folder keeps sign-ins (inferred no); whether `channel: 'msedge'` gives a fallback.
