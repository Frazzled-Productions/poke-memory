# Fail closed on malformed session JSON and actual IndexedDB open rejections during atomic pull merge (#2481 follow-up)

## Why

Post-merge review of #2525 found two fail-open / IDB-disabling gaps in `mergeSessionAtomic`:

1. `lib/review/persistence.ts` treated malformed session JSON (or a present non-string IDB record) as absent (`null`), allowing an incremental `pullAndMerge` subset to overwrite stored progress and advance `lastPullAt`.
2. Calling `openAppDb()` directly inside `mergeSessionAtomic` caused an actual `indexedDB.open` rejection to flip `idbAvailable = false` at `lib/idb/db.ts:77`, hiding existing IDB progress on subsequent reads and breaking recovery.

## What changes

- **`lib/idb/db.ts`**: Extract shared `IdbUpdateOutcome`/`IdbUpdateCompute` callback types, check transactional key presence (`store.count(key)`) alongside `store.get(key)` inside `idbUpdateKey` so stored `undefined` is distinguished from key absence, and add `idbTryUpdateKey` to restore `idbAvailable` if `openAppDb()` rejects transiently.
- **`lib/review/persistence.ts`**: Use `idbTryUpdateKey` in `mergeSessionAtomic` and validate stored session records strictly (`parseAtomicCurrentSession` / `readLocalStorageSessionStrict`) so malformed JSON, invalid session schemas, present non-string IDB records (including stored `undefined`), and thrown `localStorage.getItem` reads abort the transaction and return `{ ok: false, reason: "unknown" }` without overwriting storage or advancing cursors.
- **`lib/review/persistence.test.ts` & `lib/sync/pullAndMerge.inflight.test.ts`**: Add regressions proving malformed JSON, stored `undefined`, non-string IDB records, and thrown `localStorage` reads fail closed (preserving both stored data and `lastPullAt`) and proving a real `indexedDB.open` rejection keeps IDB enabled, preserves progress and `lastPullAt`, and recovers cleanly on the next pull.
