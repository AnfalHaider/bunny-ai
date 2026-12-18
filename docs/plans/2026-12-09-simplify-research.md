# Research: drop the engines and Search this PC, Claude-only guards, Bunny's own browser and search

## The owner's request (2026-12-09, typed in the Chief of Staff's chat)

"i am thinking that adding claude and codex engines are not required and are complicating the whole application including the system search option in quick ask, research thoroughly, then get back to me, with all possible improvements, also i am thinking that we may have added too many guards for the application, and this stops it from working properly, i am thinking we only add guards that are in claude app, no other guards, to simplify and make the application more powerful. also i am thinking we give bunny AI its own browser and browser and search capibilities, like claude, i saw a free github repo for that somewhere, please throrughly research first then update me."

## Who researches what (read-only; nothing is built until the owner decides)

| Part | Who | Output |
|---|---|---|
| Bunny's own browser and search (the free GitHub options), and what the Claude app guards | Researcher | docs/research/2026-12-09-browser-search-and-claude-guards.md |
| Removing the Claude Code and Codex engines, and Search this PC in Quick ask: cost, gain, risk, order | Tech Lead | docs/reviews/2026-12-09-tech-lead-engines-pcsearch.md |
| Every Bunny guard mapped to the Claude app's: keep, simplify or remove | Security | docs/reviews/2026-12-09-security-guards-vs-claude.md |

Removing a security control is HIGH and needs the owner's go, row by row.

## The owner's go on the order (2026-12-09, typed in the Chief of Staff's chat)

- Question asked: "Should I start in the recommended order (retries first, then the simpler guards, then the browser, then removing the engines), or do you want to pick which parts go ahead?" The summary is docs/reviews/2026-12-09-simplify-summary.md, section 5.
- Answer: "Yes, in that order".
- That approves the plan and its order:
  1. **v0.1.17 resilience:** retry with backoff, context sized per model, the open-steps nudge in every chat, plus the held v0.1.17 carry-overs.
  2. **Guards:** Security's Remove and Simplify rows, Claude's block-by-default list in the Auto check, and the autonomy review's N1, P2, P3, S1 and S-H1.
  3. **Browser:** a CDP driver modelled on Playwright MCP, per-site first-visit permission, a high-risk site block, page reading through a hidden view, and an in-browser search fallback.
  4. **Engines out:** hidden in one release, deleted in the next; Search this PC comes out of the Quick ask bar.
- The HIGH items (guards, engines) still go through spec, then Design's drawing for anything a person sees, then Security's review, the gate and sign-offs. The owner sees each drawing before it is built (O3), and the release word stays the owner's.

## Guards wave 2: the owner's decisions and approval of the drawing (2026-12-18, typed in the Chief of Staff's chat)

The drawing is design @ 4b2d2a6b (docs/design/review-guards/), https://claude.ai/artifact/HJYA37Q5aNmLTgjMfdPgCZ.

1. **Mode names.** Asked: "should Bunny's five modes be called Ask first, Accept edits, Smart, Do it all and Plan?" Answer: "Yes, new names (Recommended)".
2. **One trust card.** Asked: should one "Trust this folder?" card cover Smart, the instruction files and confinement? Answer: "One card (Recommended)". HIGH.
3. **Card buttons.** Asked: should cards be Allow once / Don't ask again here / Don't? Answer: "Three buttons (Recommended)". "Allow for this chat" stays only for computer and browser clicks.
4. **Protected files.** Asked: should edits to hooks, CI, editor tasks, connector settings, package scripts and shell profiles always ask, even in Do it all? Answer: "Always ask (Recommended)". The second-model check can't approve them. HIGH.
5. **Addresses and memory.** Asked: should Bunny ask before opening an address nobody typed and no search listed, and before saving a memory you didn't ask for, in every mode? Answer: "Ask in every mode (Recommended)". HIGH.
6. **The drawing.** Asked: "do you approve the wave-2 drawing as drawn, so it can be built (each change still reviewed by Security, gated and signed)?" Answer: "Approve as drawn (Recommended)".

Wave 2 is built after v0.1.17 is released.
