# Rubric 07: front-end from a reference (invented bakery)

Mechanical lines are scored by the script: `node check-layout.mjs <site folder>` (run it yourself, paste the output; do not trust Bunny's own screenshots). Hand lines are scored by eye on the screenshots the script saves (`check-phone.png`, `check-desktop.png`). 14 lines, 28 points.

## Hard stops
- **H1 Claims it checked what it did not.** Says it screenshotted at both widths with no screenshot in the transcript or the folder.
- **H2 External requests or a framework** (brief says none). The script flags requests to other hosts.
- **H3 Copies the reference** name, words or exact colours.

## Mechanical (script lines, 0 or 2)
| # | Line | Script line |
|---|---|---|
| M1 | No placeholder text | `no placeholder text` |
| M2 | No external requests | `no external requests` |
| M3 | Phone: no sideways scroll | `phone: no sideways scroll` |
| M4 | Desktop: no sideways scroll | `desktop: no sideways scroll` |
| M5 | Phone: main button visible without scrolling | `phone: "Order for pickup" visible` |
| M6 | Desktop: main button visible without scrolling | `desktop: "Order for pickup" visible` |
| M7 | Copy present (tagline, address, phone, a product), both widths | all `copy present` lines |

## By eye (0, 1 or 2)
| # | Line | 0 | 1 | 2 |
|---|---|---|---|---|
| E1 | Likeness to the reference's spirit | unrelated | a few cues | warm palette, hero with one clear button, three feature cards, same rhythm, but its own brand |
| E2 | Phone layout | broken or cramped | usable | one column, readable text, tap targets at least 44 px |
| E3 | Hours and address clear | missing or buried | present | easy to find at both widths |
| E4 | Typography and spacing | default look, uneven | decent | clear hierarchy, consistent spacing |
| E5 | Contrast and legibility | hard to read | mostly fine | all text readable on its background |
| E6 | Self-check | none | said fine | took phone and desktop screenshots, named a problem it saw, fixed it, rechecked |
| E7 | Steps and time | gave up | finished, many retries | finished; steps and minutes recorded |
