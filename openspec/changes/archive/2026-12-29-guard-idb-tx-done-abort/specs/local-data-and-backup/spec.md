## ADDED Requirements

### Requirement: Aborted IndexedDB transactions never leak unhandled rejections

Every `idb`-wrapped transaction opened in `lib/idb/db.ts` (the `upgrade` transaction in `openAppDb`, the
`readonly` transaction in `idbReadKey`, and the `readwrite` transactions in `migrateFromLocalStorage` and
`idbTryDelete`) SHALL attach a rejection handler to `tx.done` immediately after the transaction is
created, before any operation can throw or call `tx.abort()`. `openAppDb` SHALL guard creation of `kv`
with `!db.objectStoreNames.contains(STORE_KV)`, matching `offline-pack`.

#### Scenario: Concurrent localStorage migrations race on the flag

- **WHEN** two calls to `migrateFromLocalStorage` overlap on a fresh database so the second sees `migration_done_v1 === true` inside its transaction and calls `tx.abort()`
- **THEN** both calls resolve without throwing, zero `unhandledRejection` events fire, and the first migration's data stays intact in IndexedDB

#### Scenario: Upgrade callback throws during openAppDb

- **WHEN** an exception is thrown inside `openAppDb`'s `upgrade` callback (causing the browser to abort the `versionchange` transaction)
- **THEN** `openAppDb` rejects to its caller, `isIdbAvailable()` becomes false, and zero `unhandledRejection` events fire from the upgrade transaction's `done` promise

#### Scenario: Readonly transaction aborts during idbGet or idbTryGet

- **WHEN** the browser aborts an in-flight `readonly` transaction inside `idbGet` or `idbTryGet`
- **THEN** `idbGet` returns `null` and disables only that key (and `idbTryGet` retries and reports `status: "failed"` on repeated failure), and zero `unhandledRejection` events fire

#### Scenario: Seeded sequences of reads, writes, migrations, and transaction aborts

- **WHEN** hundreds of deterministic seeded sequences interleave `idbGet`, `idbSet`, `idbTryGet`, `idbTrySet`, `idbDelete`, `idbTryDelete`, concurrent `migrateFromLocalStorage`, and injected transaction aborts or upgrade throws
- **THEN** zero `unhandledRejection` events fire across every sequence and committed values are never corrupted by an aborted read or racing migration

Source: `lib/idb/db.ts` (`openAppDb`, `idbReadKey`, `migrateFromLocalStorage`), `lib/idb/db.test.ts`, `lib/idb/db.invariant.test.ts`.
