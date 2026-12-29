## ADDED Requirements

### Requirement: IndexedDB reads require transaction completion before returning

`idbReadKey` in `lib/idb/db.ts` SHALL attach `done.catch(() => {})` immediately when opening the
`readonly` transaction and SHALL await both `tx.store.get(key)` and `done` before returning the read
value. If `tx.done` rejects after `tx.store.get(key)` has resolved, `idbReadKey` SHALL reject with that
transaction error without emitting any `unhandledRejection` event.

#### Scenario: Transaction aborts after get resolves in idbGet

- **WHEN** `tx.store.get(key)` resolves with a stored string and the `readonly` transaction then aborts so `tx.done` rejects
- **THEN** `idbGet(key)` returns `null`, `isIdbAvailable(key)` becomes `false` while other keys remain enabled, and zero `unhandledRejection` events fire

#### Scenario: Transaction aborts after get resolves in idbTryGet

- **WHEN** `tx.store.get(key)` resolves and `tx.done` then rejects on the first read attempt in `idbTryGet(key)`
- **THEN** `idbTryGet(key)` retries once, returning `{ status: "ok", value }` if the retry completes or `{ status: "failed" }` if the retry also aborts late, with zero `unhandledRejection` events

#### Scenario: Get rejects before tx.done settles

- **WHEN** `tx.store.get(key)` rejects and `tx.done` also rejects on transaction abort
- **THEN** `idbReadKey` rejects to its caller and zero `unhandledRejection` events fire

#### Scenario: Seeded read sequences with late transaction aborts

- **WHEN** deterministic seeded sequences interleave normal reads, early aborts, and late aborts where `get` resolves before `tx.done` rejects
- **THEN** zero `unhandledRejection` events fire, key isolation and retry exhaustion match the oracle, and committed `kv` state stays intact

Source: `lib/idb/db.ts` (`idbReadKey`, `idbGet`, `idbTryGet`), `lib/idb/db.test.ts`, `lib/idb/db.invariant.test.ts`.
