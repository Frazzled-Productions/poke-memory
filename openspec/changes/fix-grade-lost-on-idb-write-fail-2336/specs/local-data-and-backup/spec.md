## MODIFIED Requirements

### Requirement: The session and grade log are read from IndexedDB first (baseline)

`loadSession` and `loadGradeLog` SHALL read IndexedDB while available; `loadSession` SHALL read
localStorage only when IndexedDB is off or empty, while `loadGradeLog` SHALL reconcile any localStorage
fallback copy with IndexedDB. `saveSession` and grade-log writes SHALL fall back to localStorage when
IndexedDB is off or a write fails, preserving prior history. The localStorage grade log SHALL be
trimmed oldest-first to 4.5 MB, keeping at least 100 entries.

#### Scenario: Offline guest, normal load

- **WHEN** a guest opens the app with no network and IndexedDB holds a session
- **THEN** the session loads from IndexedDB

#### Scenario: A save during an IndexedDB failure, then a reload

- **WHEN** one card is saved to IndexedDB, a failed write sends a two-card save to localStorage, and the page reloads
- **THEN** `saveSession` returned ok and `loadSession` returns the one-card IndexedDB copy (run against fake-indexeddb, recorded in #2236)

#### Scenario: A grade whose IndexedDB write fails

- **WHEN** `appendGradeEntry`, `removeGradeEntry` or `saveGradeLog` hits a failing IndexedDB write
- **THEN** the write falls back to localStorage preserving prior IndexedDB history, deletion tombstones, and authoritative replacements so both the same page and a subsequent reload keep newer writes and never resurrect undone or replaced entries; if localStorage also fails, `appendGradeEntry` returns `null` and no grade-log change event fires

#### Scenario: Concurrent second-tab fallback append during IndexedDB commit

- **WHEN** a second tab appends to a localStorage fallback (either an ordinary non-authoritative fallback or an authoritative fallback from an earlier failed replacement) between another tab reading its fallback snapshot and committing its IndexedDB append or undo
- **THEN** both the committing tab's append or deletion and the second tab's concurrent fallback append are reconciled and preserved across reload without resurrecting undone or replaced entries

Looks wrong: #2236 (localStorage session writes made while IndexedDB is off are not read back after a
reload once IndexedDB holds a value, and nothing merges them).

Evidence: `lib/review/persistence.ts:297-324`, `:436-465`; `lib/gradelog/fallback.ts`,
`lib/gradelog/persistence.ts`, `lib/gradelog/persistence.test.ts`, `lib/gradelog/fallback.test.ts`.
