## Why

`ReviewSession` updated the localStorage mastered-count, due-count, and has-history caches on mount and after each grade, but neither `handleUndo` nor the Cmd/Ctrl+Z undo handler rewrote them. Undoing a grade that crossed mastery, finished a due review, or graduated the first card in a language left the status bar and language-switcher due badges showing the undone value until the next grade or Practice mount (#2343).

## What Changes

- Extract `deriveProfileSessionCaches` and `syncProfileSessionCaches` in `lib/profile/sessionCaches.ts` as the single source of truth for deriving and writing `KEY_MASTERED_COUNT_BY_LOCALE`, `KEY_DUE_COUNT_BY_LOCALE`, and `KEY_HAS_HISTORY_BY_LOCALE`.
- Wire `ReviewSession` mount, grade, and `handleUndo` to `syncProfileSessionCaches` (when not superuser-guarded), updating caches/daily-summary/card state synchronously on undo before serialising undo persistence onto `persistenceChainRef` so an intervening grade during delayed undo persistence is never overwritten.
- Route the Cmd/Ctrl+Z keyboard undo listener through `handleUndoRef` so button and keyboard undo share one implementation and never drift.
- Add red-before-green regression tests in `components/review/ReviewSession.test.tsx` (button undo, Cmd+Z undo, first-graduation `hasHistory` undo, and delayed undo persistence with an intervening grade) plus a 1,000-iteration seeded property test in `lib/profile/sessionCaches.test.ts`.

## Capabilities

### Modified Capabilities

- `journey-badges-and-sharing`: Update `Mastered and due count caches (baseline)` so `ReviewSession` rewrites the mastered-count, due-count, and has-history caches on undo as well as on mount and grade.

## Impact

- `lib/profile/sessionCaches.ts` (new pure core + sync helper)
- `lib/profile/sessionCaches.test.ts` (unit + seeded invariant tests)
- `components/review/ReviewSession.tsx` and `components/review/ReviewSession.test.tsx`
- Earned badges remain latched on undo as before. No new UI chrome, buttons, settings, or copy strings.
