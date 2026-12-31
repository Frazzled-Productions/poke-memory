# Keep Grade-Log Entries When an IndexedDB Write Fails (#2336)

## Why

When an IndexedDB write for the grade log failed, two data-loss defects remained:

1. `saveGradeLog` checked `isIdbAvailable(KEY_GRADE_LOG)` only before `await idbSet(...)`, never after. Because `idbSet` swallows internal errors and turns IndexedDB off for that key, a failed write fell back to nothing, updated the in-memory cache anyway, and emitted `GRADE_LOG_CHANGED_EVENT`.
2. In `atomicUpdateGradeLog` (`appendGradeEntry`, `removeGradeEntry`, `mergeGradeLogAtomic`), falling back after an IndexedDB failure re-read `localStorage` (empty after migration) instead of preserving the pre-failure IndexedDB snapshot or in-memory cache, wiping prior history on the same page; and after a reload when IndexedDB recovered, `loadGradeLog` ignored any `localStorage` fallback copy.

## What Changes

- Add pure fallback-base selection and multiset-join store reconciliation in `lib/gradelog/fallback.ts` (`resolveFallbackBase`, `reconcileGradeLogStores`).
- Preserve the pre-failure IndexedDB snapshot (or cached log) on fallback in `atomicUpdateGradeLog`, reconcile any `localStorage` fallback copy with IndexedDB on read and subsequent IndexedDB writes, and clear the fallback copy once committed to IndexedDB.
- Re-check `isIdbAvailable(KEY_GRADE_LOG)` after `await idbSet(...)` in `saveGradeLog` so silent IndexedDB failures fall back to `localStorage`, and suppress `GRADE_LOG_CHANGED_EVENT` if both stores fail.
- Update `openspec/specs/local-data-and-backup/spec.md` (`A grade whose IndexedDB write fails`).

## Impact

- `lib/gradelog/fallback.ts` (new pure helper)
- `lib/gradelog/fallback.test.ts` (unit + 1,000-iteration seeded property tests)
- `lib/gradelog/persistence.ts` (fallback preservation, reload reconciliation, and `saveGradeLog` post-await fallback)
- `lib/gradelog/persistence.test.ts` (regression tests for `appendGradeEntry`, `removeGradeEntry`, and `saveGradeLog` IDB write failures)
