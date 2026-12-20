# Security review: E7 (phone access adapter choice) at 0673ba14

Date: 2026-12-21. Reviewer: Security. Asked by Builder E and the Chief of Staff.

**Rating: HIGH.** It touches device access, which is a security control, so the owner's go applies.

**Verdict: PASS.**

## Scope

- One commit, 0673ba14, on 9ecc2561. I read `git diff 9ecc2561 0673ba14`, which touches:
  - `remoteAccess.js`;
  - `app.js` (remoteStatus, remoteSet, resumeRemote);
  - `settings.html`;
  - one new unit test file and one new e2e file.
- I ran `node --test test/lan-adapter.test.js` at 0673ba14: 7/7 pass.
- I ran no e2e. Builder reports 26/26.
- Like Builder, I didn't run Get-NetRoute on a real adapter.

## The PowerShell call: no injection

- **The command is one fixed string** (`Get-NetRoute -DestinationPrefix 0.0.0.0/0 ... -ExpandProperty InterfaceAlias`). Nothing from a request, a file or the network is put into it.
- **How it runs:** through `execFile` with arguments (no shell), from the full path `powershellPath()`, with `-NoProfile -NonInteractive`. It has a 5 s timeout, a hidden window and `safeEnv({})`. That is the same pattern as the existing `networkProfileOf` call, which already passed review.
- **If it fails** (error, timeout or empty output), the value is null and the ranking falls back to adapter order.
- **What its output can affect:** only `defaultRoute`, through an exact name comparison with Node's own adapter names. That changes the ranking and nothing else.

## Can a saved or requested adapter name widen what's listened on? No

- **The name is checked.** It must be a string of at most 120 characters, or the request gets a 400.
- **The name only selects; it never supplies an address.** `chooseLan` takes the address only from `os.networkInterfaces()`:
  - IPv4 only;
  - not internal;
  - in a private range (10/8, 172.16/12 or 192.168/16).

  A name that doesn't exactly match one of those adapters gives `missing: true`:
  - PUT returns 400 `remote.adapter`, nothing opens, and nothing is saved, because `preferredAdapter` is set only after a successful start;
  - at restart, it says "Not opened: …" and stays closed.

  So a stored or requested name can never point the listener at 0.0.0.0, a public address or an address from a request. It can never open somewhere other than the adapter named.
- **The server still listens on one specific address**, the one from `chooseLan`. The rules that keep it closed are unchanged: private IPv4 only, never 0.0.0.0, and the network-name check at restart (RS-4).
- **Phones can't reach it.** `/api/remote` is reachable only from Bunny's window:
  - writes are on the window-only list;
  - `deviceRefusal` refuses every `/api/remote*` request from any device, at any level, GET included.

  So the new adapter list in the status (names and private addresses, including VPN adapters) is never shown to a phone.
- **The page shows names as plain text.** `settings.html` builds the `<option>` elements with `textContent`, so an adapter's name can't inject markup.

## Notes (not blocking)

- **N1 (LOW):** the person can still choose a virtual or VPN adapter on purpose. The list marks it "virtual, a phone usually cannot reach it". On an overlay VPN with private addresses (ZeroTier, WireGuard), that would open Bunny to everyone on that VPN; the passcode is still needed.

  When no real adapter has a private address, the automatic choice can also land on a virtual one, as `findLanAddress` already could before E7. That's not a widening.

  Suggestion: for VPN or tunnel adapters, say "people on this VPN could reach it" rather than only "virtual".
- **N2 (note):** Get-NetRoute has not been run on a real PC. If it doesn't work, nothing gets less safe; only the order of the list changes. Someone should still check it once on the owner's PC before release, in Bunny's window, with an invented profile.

## Re-check at 0074589a (supersedes the PASS at 0673ba14): PASS

- **The only change since 0673ba14** is commit 0074589a (Security N1):
  - a `vpn` flag on candidates, by adapter name (vpn, wireguard, tailscale, zerotier, tunnel, tap, tun, utun);
  - passed through the window-only status;
  - shown in Settings as "VPN: people on this VPN could reach Bunny", with `textContent`.
- **What did not change:** the flag is for display only. The ranking (`rank` uses `virtual` and `defaultRoute`), `chooseLan`, the address source and the PUT checks are all unchanged.
- **Tests:** I ran `node --test test/lan-adapter.test.js` at 0074589a: 8/8 pass.
- **N2:** Builder E reports running the exact Get-NetRoute command read-only on a PC. It answered "Wi-Fi", which ranked first with defaultRoute true. Only one adapter was present, so the ordering of virtual adapters is still tested only with invented adapters.

## Re-check at 8eac526a (supersedes 0074589a): PASS

`git diff 0074589a 8eac526a` touches only `src/ui/settings.html` (5 lines) and `e2e/lan-adapter.spec.js`:

- **715b4b08.** When the adapter in use is a VPN, the status line adds "People on this VPN could reach Bunny (they still need the passcode)", using `textContent`.
- **8eac526a.** CSS only: `min-width:0`, `width:100%` and `overflow-wrap:anywhere`.

No server code, address choice or check changed. I read the diff only and ran no tests.
