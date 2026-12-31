## MODIFIED Requirements

### Requirement: Saved sessions live in IndexedDB with a localStorage fallback (baseline)

Which store is read and written is owned by `local-data-and-backup`. A `localStorage` write failure SHALL return
`quota` or `unknown` rather than throw, and a save on the server SHALL do nothing. Any failed result SHALL set the
dismissible storage banner, including `unknown`, and the next successful save SHALL clear it. The banner SHALL render
inside the top floating overlay on active card, countdown, and end screens (both summary and Higher or Lower).

#### Scenario: Private browsing with no IndexedDB
- **WHEN** IndexedDB is unavailable
- **THEN** load and save use `localStorage` without touching IndexedDB

#### Scenario: Silent IndexedDB failure
- **WHEN** `idbSet` swallows an error and turns IndexedDB off
- **THEN** the save writes `localStorage` and returns `{ ok: true }`

#### Scenario: Storage full
- **WHEN** the `localStorage` write raises a quota error
- **THEN** `{ ok: false, reason: "quota" }` returns and the banner shows

#### Scenario: Last card's save fails
- **WHEN** the save of the last card in play fails
- **THEN** the countdown or end screen (summary or Higher or Lower) renders the dismissible storage banner inside the top floating overlay
