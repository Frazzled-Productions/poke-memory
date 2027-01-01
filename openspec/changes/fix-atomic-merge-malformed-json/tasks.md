## Tasks

- [x] Extract shared `IdbUpdateOutcome`/`IdbUpdateCompute` types, check transactional key presence (`store.count(key)`) in `idbUpdateKey` and `idbTryGet` (`idbReadKeyWithPresence`), and add `idbTryUpdateKey` in `lib/idb/db.ts` to preserve `idbAvailable` on transient `openAppDb()` rejections.
- [x] Fail closed in `lookAtSession`, `readSession`, and `mergeSessionAtomic` (`lib/review/persistence.ts`) when stored session data is malformed JSON, invalid schema, a present non-string IDB record (including stored `undefined`), or a thrown `localStorage.getItem` read, including after `idbTurnOff`.
- [x] Abort `archiveUserData` (`lib/storage/userArchive.ts`) on `idbTryGet` `"corrupt"` so `guardAccountSwitch` returns `false` with unchanged ownership and zero deletes.
- [x] Add RED-before-GREEN regressions in `lib/idb/db.test.ts`, `lib/review/persistence.test.ts`, `lib/storage/userArchive.test.ts`, `lib/sync/guardAccountSwitch.test.ts`, and `lib/sync/pullAndMerge.inflight.test.ts` for malformed session JSON, stored `undefined`, non-string IDB records (with IDB enabled, after `idbTurnOff`, and during account switch), thrown `localStorage` reads, and genuine `indexedDB.open` rejections.
- [x] Verify `openspec validate --strict`, mutation kills, 100% diff coverage, lint, typecheck, Knip, jscpd, and gitleaks.
