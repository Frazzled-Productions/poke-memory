## MODIFIED Requirements

### Requirement: Grade applies in a fixed order (baseline)

A grade SHALL compute the next state, decode the next card's sprites, wait for audio if that setting is on, enqueue
the sync, update the screen, then chain the device save and log write behind any earlier grade. The log SHALL be written only after a successful save. A grade SHALL be dropped when the
page is left during the waits, and a queued save step SHALL be skipped after unmount (looks like a bug, #2264). A
`nextReview` error SHALL skip the grade and show a banner.

#### Scenario: Slow disk
- **WHEN** `saveSession` has not resolved
- **THEN** the next card is already on screen

#### Scenario: Save fails
- **WHEN** the save returns not ok
- **THEN** no grade-log entry is written, the banner shows and no Undo is armed for this grade

#### Scenario: Leaving during the audio wait
- **WHEN** the player navigates away before the audio finishes
- **THEN** the card is not graded, but the practice count and learn-first save have already run (#2264)

#### Scenario: Corrupt grade value
- **WHEN** `nextReview` throws
- **THEN** the session continues with a localised error banner

#### Scenario: Steady-state grade swap precedes persistence in E2E
- **WHEN** the Chromium grade-timing spec grades steady-state review cards after initial boot network activity settles with Service Worker install blocked
- **THEN** each steady-state card swaps to the next `Reveal` button before `poke-memory:grade-log-appended` fires, with median swap latency under 250 ms and max under 600 ms (#2364)

<!-- source: RS:2554-2617; RS:2650-2665; RS:2676-2802; RS:2819-2921; RS:2935-2956; components/review/ReviewSession.test.tsx:2013; components/review/ReviewSession.test.tsx:4278; components/review/ReviewSession.test.tsx:4541; components/review/ReviewSession.test.tsx:4586; components/review/ReviewSession.test.tsx:4640; e2e/practice-grade-timing.spec.ts -->
