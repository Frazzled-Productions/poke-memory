## Tasks

- [x] Extract shared `IdbUpdateOutcome`/`IdbUpdateCompute` types, check transactional key presence (`store.count(key)`) in `idbUpdateKey`, and add `idbTryUpdateKey` in `lib/idb/db.ts` to preserve `idbAvailable` on transient `openAppDb()` rejections.
- [x] Fail closed in `mergeSessionAtomic` (`lib/review/persistence.ts`) when stored session data is malformed JSON, invalid schema, a present non-string IDB record (including stored `undefined`), or a thrown `localStorage.getItem` read.
- [x] Add RED-before-GREEN regressions in `lib/review/persistence.test.ts` and `lib/sync/pullAndMerge.inflight.test.ts` for malformed session JSON, stored `undefined`, non-string IDB records, thrown `localStorage` reads, and genuine `indexedDB.open` rejections.
- [x] Verify `openspec validate --strict`, mutation kills, 100% diff coverage, lint, typecheck, Knip, jscpd, and gitleaks.
