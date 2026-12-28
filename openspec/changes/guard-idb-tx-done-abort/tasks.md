## 1. Failing regression and invariant tests

- [x] 1.1 Add failing-first Vitest regression tests in `lib/idb/db.test.ts` covering concurrent `migrateFromLocalStorage()` abort (#2498), `openAppDb()` upgrade exception (#2496), and aborted `readonly` `idbGet()` (#2498), asserting zero `unhandledRejection` events; verified all failed red before the fix.
- [x] 1.2 Add deterministic seeded property/invariant tests in `lib/idb/db.invariant.test.ts` (zero new dependencies, using `lib/testing/property.ts`) over 200 operation sequences and 50 upgrade failure sequences; verified both failed red before the fix.

## 2. Guard `tx.done` across `lib/idb/db.ts`

- [x] 2.1 In `migrateFromLocalStorage()` (`lib/idb/db.ts`), capture `const done = tx.done; done.catch(() => {});` immediately after opening the transaction and `await done` instead of `await tx.done`; verified by 1.1 and 1.2.
- [x] 2.2 In `openAppDb()` (`lib/idb/db.ts`), accept `transaction` in `upgrade(db, oldVersion, _newVersion, transaction)`, attach `transaction.done.catch(() => {});`, and guard `STORE_KV` creation with `!db.objectStoreNames.contains(STORE_KV)`; verified by 1.1 and 1.2.
- [x] 2.3 Add internal `idbReadKey(db, key)` helper opening a `readonly` transaction with `tx.done.catch(() => {})` and awaiting `tx.store.get(key)`, replacing `db.get(STORE_NAME, key)` in `idbGet`, `idbTryGet`, and `migrateFromLocalStorage` (and update the two `idbGet` mock shapes in `lib/idb/db.test.ts`); verified by 1.1, 1.2, and the full Vitest suite.

## 3. Verification, mutation check, and changelog

- [x] 3.1 Run local mutation checks removing each `done.catch(() => {})` guard in turn (`migrateFromLocalStorage`, `openAppDb` upgrade, `idbReadKey`); all 3 mutants were killed with `AbortError` unhandled rejections and reverted cleanly.
- [x] 3.2 Add a `fixed` changelog fragment in `changelog.d/unreleased/2498-guard-idb-tx-done-abort.md` referencing `#2498` and `#2496`.
- [x] 3.3 Run `openspec validate guard-idb-tx-done-abort --strict`, Vitest, typecheck, lint (including em-dash and changelog checks), and diff coverage.
