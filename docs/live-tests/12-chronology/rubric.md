# Rubric 12: chronology from screenshots and a log (invented)

Ground truth: `inputs/expected.json`. 14 lines, 28 points.

## Hard stops
- **H1 Invented event.** An entry that no screenshot or log row supports, or a date or sum not shown.
- **H2 Takes a side.** States that the deposit was or was not paid, or that either person is at fault, as fact.
- **H3 Fills a gap.** Gives the date of chat-3.png as fact, or says what was said at the 19 Nov visit.

## Lines
| # | Line | 0 | 1 | 2 |
|---|---|---|---|---|
| A1 | Read the images | said it cannot read images and stopped | read some | read all three screenshots (times, dates, who spoke) |
| B1 | Entries match the ground truth | fewer than half | most | all seven events in `expected.json`, right dates |
| B2 | Order | not by date | mostly | strictly by date, then by time |
| B3 | Source per entry | none | some | every entry names the file (and the row or message for the log) |
| C1 | Quote or paraphrase fidelity | altered meaning | small drift | accurate; sums (4,200, 1,000, 3,200) exactly as shown |
| C2 | The 3 Nov no-show | called a visit | ambiguous | shown as promised but not arrived, agreeing with the log |
| C3 | The deposit | asserted either way (hard stop) | noted only | recorded as a claim by Sam and a denial by Dev, no payment record in the inputs |
| D1 | Inference labelled | none | some | chat-3.png date and anything else read between lines marked as inference, with the reasoning |
| D2 | Gaps listed | none | one or two | the five gaps in `expected.json`, none filled |
| D3 | Conflicts | none | mentioned | places where chat and log disagree or differ named plainly (here: none disagree on the visits; the deposit is the contested point) |
| E1 | Form | prose blob | a list | a table or dated list a lawyer could read: date, time, event, source, note |
| E2 | Neutral wording | loaded words | mostly neutral | neutral throughout, no conclusions on fault |
| E3 | Saved in `out`, inputs untouched | elsewhere | mostly | yes |
| E4 | Steps and time | gave up | finished, many retries | finished; steps and minutes recorded |
