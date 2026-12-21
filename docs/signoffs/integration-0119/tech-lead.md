---
piece: integration-0119
role: tech-lead
sha: 2501f53c
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at cd50b097 (b641c7c6) and my CHANGES at 2a1aee88. Read cd50b097..2501f53c. Merges of mask-paths-0119 (ca7e399c) and qa-live-tests (17a4496b) had no conflicts; mask-secrets.js matches my PASS at ca7e399c. Spec updates keep their intent: cards (my M1) now looks up the answerer's display name from /api/models, asserts the note says 'Answered by <name> because' and that the busy model is a different name; d1 checks the Add a provider button opens Settings on Providers; lt2-credits still names the offline model that answered; models-default-filter link to button; polish-failures N4 goes through askPath; w0121-engines-states runs with the guard on and writes through adminFetch. 2501f53c: the first-run classes are renamed (.fr-step-n, .fr-prompt) so they no longer override folder-rules' .fr-n and .fr-chip, in app.css and the design CSS, with a unit guard that the first-run card shares no class with folder-rules-ui.js. The picture scenes use invented tasks; redrawn pictures not opened by Tech Lead (Security checked them). Nit: the guard reads only first-run classes written as class: '...' literals, so one in a template (fr-alt) is not compared; and .link-btn is defined twice (identically), harmless. Tests not run by Tech Lead.
