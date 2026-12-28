## 1. Failing regression and invariant tests

- [x] 1.1 Add failing-first regression tests in `lib/idb/db.test.ts` where `tx.store.get(key)` resolves before `tx.done` rejects, verifying `idbGet` returns `null` and disables only that key, `idbTryGet` retries once and returns `{ status: "failed" }` when retries exhaust, and zero `unhandledRejection` events fire; confirmed all 3 failed red before the fix.
- [x] 1.2 Extend `lib/idb/db.invariant.test.ts` to cover late-aborting `readonly` transactions where `get` resolves before `tx.done` rejects across 200 seeded sequences; confirmed it failed red before the fix.

## 2. Await transaction completion in `idbReadKey`

- [x] 2.1 In `lib/idb/db.ts::idbReadKey`, keep `done.catch(() => {})` immediately after opening the transaction and await both `tx.store.get(key)` and `done` before returning; verified by 1.1, 1.2, and the full Vitest suite.

## 3. Verification, mutation check, and changelog

- [x] 3.1 Run local mutation checks: removing `await done;` was killed by both `late abort after get resolves` tests; removing `done.catch(() => {})` was killed by `aborted readonly transaction in idbGet()`; both reverted cleanly.
- [x] 3.2 Add a `fixed` changelog fragment in `changelog.d/unreleased/2500-idb-read-key-late-abort.md` referencing PR #2500.
- [x] 3.3 Run `openspec validate idb-read-key-late-abort --strict`, `npm run lint`, `npm run typecheck`, Vitest, and diff coverage.
