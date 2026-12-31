## Why

After a single IndexedDB error on a page, `idbDelete` silently no-ops for the rest of the page's lifetime because the key or database is marked unavailable. Because `clearLocalProgress` relied on `idbDelete`, resetting progress on that page left the IndexedDB review session, grade log, migration flag, and pending-grade queue intact, so old progress returned after a page reload (#2337).

## What Changes

- Replace the four `idbDelete` calls in `lib/storage/reset.ts` with a single atomic `idbTryDelete(RESET_IDB_KEYS)` call (which bypasses page-scoped IndexedDB off-switches and retries once on transient open/delete failures), reconnecting those keys via `idbReconnect` when IndexedDB is present and the delete succeeds.
- Export `RESET_IDB_KEYS` and the pure `shouldClearLocalStorageKey` predicate from `lib/storage/reset.ts`.
- Add red-before-green regression tests in `lib/storage/reset.test.ts` and a 100-seed deterministic fault-injection invariant suite in `lib/storage/reset.invariant.test.ts` against `fake-indexeddb`.

## Capabilities

### Modified Capabilities

- `local-data-and-backup`: Update `A local reset clears progress but keeps the settings keys and archives (baseline)` so a local reset deletes the four IndexedDB progress keys even after an earlier IndexedDB failure on that page and holds after reload.

## Impact

- `lib/storage/reset.ts` (used by guest reset, signed-in `resetAllProgressEverywhere`, `deleteAccountEverywhere`, `app/error.tsx`, and remote reset reconciliation in `pullAndMerge`)
- `lib/storage/reset.test.ts`, `lib/storage/reset.invariant.test.ts`
