---
piece: integration-0119
role: tech-lead
sha: cd50b097
verdict: PASS
date: 2026-12-21
---

Covers the integration's own commits and its conflict resolutions, not the merged pieces (each has its own sign-off). Read with git show --remerge-diff on all 12 merges and the diff 7cc24801..cd50b097. Own commits: ce27ff6d (handover import path), ed05058a (one holdsPcText: quickask's flags plus older chats' wording; it only ever leaves more out), 40079def (README), 7cc24801 (Clear browsing data on askConfirm, words translated), 8531f442 (LF line endings; tests updated for engines-out, agent-like-claude and voice-input wording), 692663a2 (version 0.1.19), df732fa8 (my M1: the two .task-item.is-doing rules back in app.css and the design CSS, with a unit check; my L1: no V0115 markers left), cd50b097 (Security F1: only names ending in key, token, secret or password; --no-* never; a next argument starting with - or @ or holding a path is shown). Resolutions keep every piece's change: windowOnly keys, the sessions.js key list (shortAnswer, pcTainted, pcSources, origin), createApp's speechFetch and stallWaivers, customize.html askPath plus polish N4, settings.html polish N3 plus signin-once. No conflict markers at the tip; the push hook checks the whole diff to main. LOW (follow-up): plainValue treats any value with a slash or backslash as a path and shows it, so a base64 token after --token (often holding a slash) is shown in full; better to call it a path only when it starts with a drive letter, a dot or a slash. The v0.1.19 release notes draft was not reviewed here. Tests not run by Tech Lead; the gate is running.
