# Fail closed on malformed session JSON and actual IndexedDB open rejections during atomic pull merge (#2481 follow-up)

## Why

Post-merge review of #2525 found two fail-open / IDB-disabling gaps in `mergeSessionAtomic`:

1. `lib/review/persistence.ts` treated malformed session JSON (or a present non-string IDB record) as absent (`null`), allowing an incremental `pullAndMerge` subset to overwrite stored progress and advance `lastPullAt`.
2. Calling `openAppDb()` directly inside `mergeSessionAtomic` caused an actual `indexedDB.open` rejection to flip `idbAvailable = false` at `lib/idb/db.ts:77`, hiding existing IDB progress on subsequent reads and breaking recovery.

## What changes

- **`lib/idb/db.ts`**: Extract shared `IdbUpdateOutcome`/`IdbUpdateCompute` callback types, check transactional key presence (`store.count(key)`) alongside `store.get(key)` inside `idbUpdateKey` and `idbTryGet` (`idbReadKeyWithPresence`) so stored `undefined` and non-string entries report corruption instead of collapsing to absence, and add `idbTryUpdateKey` to restore `idbAvailable` if `openAppDb()` rejects transiently.
- **`lib/review/persistence.ts`**: Use `idbTryUpdateKey` in `mergeSessionAtomic` and validate stored session records strictly in both the transactional IDB path (`parseAtomicCurrentSession`) and the disabled-key / fallback path (`lookAtSession` / `readLocalStorageSessionStrict`) so malformed JSON, invalid session schemas, present non-string IDB records (including stored `undefined`), and thrown `localStorage.getItem` reads abort with zero writes and unchanged cursors even after `idbTurnOff`.
- **`lib/storage/userArchive.ts`**: Abort `archiveUserData` (return `false`) whenever `idbTryGet` reports `"corrupt"`, preventing `guardAccountSwitch` from deleting originals or changing ownership on an incomplete archive.
- **`lib/idb/db.test.ts`, `lib/review/persistence.test.ts`, `lib/storage/userArchive.test.ts`, `lib/sync/guardAccountSwitch.test.ts` & `lib/sync/pullAndMerge.inflight.test.ts`**: Add regressions proving `idbTryGet` distinguishes absence from corruption, proving `archiveUserData`/`guardAccountSwitch` abort with unchanged ownership and zero deletes on corrupt IDB entries, proving malformed JSON, stored `undefined`, non-string IDB records (both with IDB enabled and after `idbTurnOff`), and thrown `localStorage` reads fail closed with zero writes and unchanged `lastPullAt`, and proving a real `indexedDB.open` rejection keeps IDB enabled, preserves progress and `lastPullAt`, and recovers cleanly on the next pull.
