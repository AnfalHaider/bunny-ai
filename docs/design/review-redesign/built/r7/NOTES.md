# R7 Settings: what is built

Pictures: invented profile, test mode, a stand-in for the desktop bridge. The network address in the Phone and browser pictures is made up.

## Inventory rows

| Rows | Built | Commit |
|---|---|---|
| ST1-ST7 (You) | Kept, under You: Profile and Accounts | a5fbaf3b |
| ST8-ST12, ST14-ST18 (Look and feel), ST19, A6 page zoom | Kept, under Theme and text, Chats, Code | a5fbaf3b |
| ST13 | Kept as "Label chats by status": the switch labels chats, it does not sort them | a5fbaf3b |
| ST20-ST24, ST26 (Memory) | Kept, names from the drawing | a5fbaf3b |
| ST25, PL15, A32 (your memories, switches, suggestions) | In Settings, Memory; gone from the Automation page | 33c83414 |
| ST27-ST39 (Abilities) | Kept, under In chats and On this PC | a5fbaf3b |
| ST40-ST47, ST62-ST65, ST67-ST70 (How Bunny works) | Kept, under Long jobs, After a reply, Models, Git | a5fbaf3b |
| ST48-ST61 (Permissions) | Kept; Deny reads "Never"; long warnings under "More about this"; the Auto keys warning shows when Auto is chosen | a5fbaf3b |
| ST66 | The "Open Appearance" link is gone: code settings are in Look and feel | a5fbaf3b |
| ST71-ST73 (Usage and data) | Kept | a5fbaf3b |
| ST75-ST80 (Desktop and Quick ask) | Kept | a5fbaf3b |
| ST81-ST90 (Phone and browser) | Kept, own section | a5fbaf3b |
| ST91-ST96 (About) | Kept | a5fbaf3b |
| B17 search down to one setting | Page side built (`?q=`, message `bunny:settings-search`); the search box is in the chat page | 3c88f054 |

## Waiting on shared files (Builder D)

- The ten rows in the Settings menu, and sending the search text to the page (`index.html`, `chat.js`).
- Merging `i18n-places.js` into `i18n.js`.
- Remote notices should open `devices`, not `desktop` (`chat.js`, `openSettings('desktop')`).
- "Settings, Capabilities" in chat cards should read "Abilities".
- ST41 test-mode banner and ST74 menu dot are in the app frame.

## Not checked

- No end-to-end run: the changed specs were only syntax-checked.
- The other devices flow turned on (passcode step, device list, levels) was not opened.
- Not looked at: keyboard-only walk, contrast measurement, Arabic (the app is English only today).

## After review (2026-12-27)

- Words: "A Never rule wins over Ask, and Ask wins over Allow." "Code mode" is now "a chat with a folder" (lands with R4).
- A line appears, on load and on change, when the second-model check is off or commands are not kept inside the folder.
- Long notes in Abilities and Quick ask are under "More about this", whole. Excluded folders, Activity and Save key are buttons.
- Phone and browser has two groups. The pictures `devices-*` walk the flow with a made-up server (no port opened, invented devices and addresses). The Everything warning was cut off at 360 px in the Settings page; fixed there.
- Accepted or not drawn: code colours are two lists with a preview (the drawing has one). "Where it is / Open folder" and "Try it / Open the bar" are not built: the app has no such action. "Left over from Claude Code and Codex" shows only when there is something left over, and "Browser sign-ins and cookies" only in Bunny's own window.

Old mode names still on screen, all outside my files (for Builder D with R4): `index.html`, `chat.js` ("Code mode", "Chat mode", "Working folder" card).
