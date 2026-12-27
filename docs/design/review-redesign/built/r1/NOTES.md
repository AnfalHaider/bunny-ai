# R1 build notes (2026-12-27)

Pictures: `home`, `chat`, `menu`, `dialog`, `settings` (and `providers`) at 360 and 1360 wide, light and dark, from an invented profile.
Contrast figures: `contrast.txt` (output of `scripts/contrast.mjs`; every pair 4.5:1 or better).

## Hooks and strings changed
- New hooks: `#starters` (`.starter`, `data-starter`), `#waiting` / `#waiting-list` (`.wait-row`, `data-session`), `.peek-anchor` (decorative bunny, aria-hidden). Existing `#empty`, `#greeting`, `#empty-text`, first-run card, `#prompt-suggestions` untouched.
- New i18n keys (en, es, fr, ar): `chat.starter4`, `chat.starters`, `chat.waiting`, `chat.needsYou`. The first three starters reuse `firstRun.prompt1-3`; the fourth comes from the drawing.
- Interface font select: new first option `bunny` (default: Source Sans 3 and Nunito); `system` now means the old Inter/Segoe stack. A stored value always stays; an absent value gets the new look.
- Window/page flash colours: `#faf9f6` to `#ffffff`, `#141518` to `#1b1527` (api.js, electron main and own-pages, manifest, meta theme-color, offline/signin pages). Tests that assert them changed in the same commit (install-app, theme-shell, webapp unit; theme-apply, webapp e2e): the values only, nothing loosened.
- Light `--ok-text` and `--warn-text` darkened (`#146040`, `#96390a`) so the status tags stay 4.5:1 (`scripts/contrast.mjs`).

## Not checked
- "Waiting for you" not pictured (invented profile has no chat that needs the person); logic is a filter on already-loaded chats.
- No full suite, no e2e, no gate. Input borders (`--line-strong`) are about 1.7:1 on the page colour, not raised.
- 390 and 1024 widths, keyboard and reduced-motion walk not done.

## e2e specs to run later
fonts, brand-bunny, chips-new-chat, composer-under, d1-design-fixes, design-pass2-0119, install-app, chat-switch, theme-apply, webapp, plus any first-run and empty-state specs.

## Release-note risk (fonts)
Someone who once clicked "Default · System" in Settings has `interfaceFont = system` saved, so they keep the old look (and the old look on headings too). They can pick "Bunny default" in Settings. A person who never touched the setting gets the new default. A chosen font also covers headings; Nunito headings come only with the Bunny default. Option labels: "Bunny default" / "System font" (all four languages, no font name). Unit tests: test/interface-font.test.js (absent, '', 'system', a named font, response and code font). The settings route accepts '' (no check on interfaceFont), no server change.

## Follow-up round (Chief and Design findings)
- New chat screen order: greeting, message box, starters, "Waiting for you" (box and its ids stay where they were in the page; layout only, so focus and drafts survive). Bunny raised above the box edge (eyes and nose show) at 360 and 1360. One line under the greeting at most (the generic title and "Type below to start." are hidden when starters show).
- Ears: they lean when the message box has focus; still with reduced motion (OS setting and the Motion setting). Blink also stops.
- Field edges: new token `--field-line` (light #8a7fa6, dark #7a6e96): 3.7:1 / 3.2:1 on white / sidebar tint, 3.8:1 / 3.4:1 on the dark page / dark surface. Used by inputs, selects, textareas and the message box.
- Phone: selects and text fields on pages are at least 44 px tall. Palette list scrolls with room for its last row; its grey line sits under the name. Model sheet highlights the whole selected row.
- Pictures added: waiting-*, confirm-*, textdlg-* (delete chat, rename chat), all 360/1360, light/dark.
- Not changed: the greeting still rotates (the drawing's "Hop in, Sam. What's on your mind?" is one of the lines); owner may choose. Incognito greeting wording not touched.
