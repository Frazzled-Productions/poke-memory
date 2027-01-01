## Tasks

- [x] Add `idbTryUpdateKey` in `lib/idb/db.ts` to preserve `idbAvailable` on transient `openAppDb()` rejections.
- [x] Fail closed in `mergeSessionAtomic` (`lib/review/persistence.ts`) when stored session data is malformed JSON, invalid schema, or a present non-string IDB record.
- [x] Add RED-before-GREEN regressions in `lib/review/persistence.test.ts` and `lib/sync/pullAndMerge.inflight.test.ts` for malformed session JSON, non-string IDB records, and genuine `indexedDB.open` rejections.
- [x] Verify `openspec validate --strict`, mutation kills, 100% diff coverage, lint, typecheck, Knip, jscpd, and gitleaks.
