# Builder E - session log

Newest entry on top. Only this session writes this file.

## 2026-12-21 - E7: phone access picks the adapter with the default route

**Task:** the owner's "Fix these first" (2026-12-21) from the live-test audit: phone access opened on the first private IPv4 address, which on a PC with WSL, Hyper-V, Docker or a VPN is often a virtual adapter a phone cannot reach.

**What I built** (branch `claude/lt-e`, cut from 9ecc2561)
- `src/server/remoteAccess.js`: `lanCandidates` / `chooseLan` rank private IPv4 adapters: the default-route adapter that is not virtual first, then other real adapters, then virtual ones (name matches vEthernet, WSL, Hyper-V, Docker, VirtualBox, VMware, VPN, TAP, tun, Tailscale, ZeroTier and similar, or a maker MAC prefix). Each candidate carries `virtual`, `vpn` and `defaultRoute`. `defaultRouteAlias` asks Windows PowerShell for `Get-NetRoute` (default route 0.0.0.0/0, lowest metric), cached 10 s, null on other platforms. `findLanAddress` is now a thin wrapper.
- `src/server/app.js`: `PUT /api/remote` takes an optional adapter NAME, checked against this PC's own adapters. An address, a non-string or a gone adapter gets 400 `remote.adapter`; nothing opens and nothing is saved. The choice is saved as `adapter` in `remote-state.json` (also when off). At restart a gone adapter keeps Bunny closed, with a sentence. The server never takes an address from a request. `remoteStatus` reports the adapter in use and the list.
- `src/ui/settings.html`: row `#remote-adapter-row` names the adapter and address and says why it was picked, with a select to choose another by name. A VPN adapter is marked ("people on this VPN could reach Bunny, they still need the passcode"), a virtual one is marked as usually not reachable by a phone.
- 390 px fix (Design's note): the label, select and note could shrink (`min-width:0`, select `width:100%`, note wraps), so the row stays inside its card.
- Tests: `test/lan-adapter.test.js` (8), `e2e/lan-adapter.spec.js` (4, including 390 px). `remote-access`, `remote-stay`, `remote-notice` and `device-level` still pass.

**Shas:** 0673ba14 (the feature), 0074589a (Security N1: VPN mark), 715b4b08 (VPN sentence in the row), 8eac526a (390 px). Security PASS at 0074589a (sign-off bdeb1309); the two display-only commits after it are for Security to cover at integration.

**Checked, and not checked**
- On this PC the read-only `Get-NetRoute` query answered "Wi-Fi" and `defaultRouteAlias` returned the same. Only one real adapter exists here, so the virtual-adapter ordering is tested with invented adapters only, never on a PC with WSL or a VPN.
- I did not confirm the 390 px e2e fails without the CSS fix, and I looked at no screenshot of it; Design re-checks at 390 px.
- I never ran `node scripts/gate.mjs` on any E7 sha.

**Lesson:** a network choice that depends on the machine (which adapter a phone can reach) cannot be proven with one real adapter. Build the ranking as a pure function over a list of adapters, test it with invented lists, and say plainly that the real-machine case was not seen.
