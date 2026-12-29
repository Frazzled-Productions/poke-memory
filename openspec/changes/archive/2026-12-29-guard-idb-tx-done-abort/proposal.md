## Why

Two unresolved Sentry EU issues (`POKE-MEMORY-E` / #2498 `Error: AbortError: AbortError` and `POKE-MEMORY-F` / #2496 `Error: AbortError: Uncaught exception in event handler.`) report unhandled promise rejections on `/` with no stack trace.

In `idb@8.0.3`, wrapping any `IDBTransaction` eagerly creates a `tx.done` promise that rejects with `tx.error || new DOMException("AbortError", "AbortError")` whenever the transaction aborts. Three paths in `lib/idb/db.ts` leave `tx.done` unobserved:

- `migrateFromLocalStorage()` calls `tx.abort(); return;` when two calls race on `migration_done_v1` (or can reject on `store.get`/`store.put` before `await tx.done`), leaking `DOMException("AbortError", "AbortError")` (#2498).
- `openAppDb()` ignores the `transaction` parameter in `openDB`'s `upgrade` callback, so if an exception escapes `upgrade` (or the upgrade transaction aborts), `transaction.done` leaks `tx.error` (in Chromium/Blink: `AbortError: Uncaught exception in event handler.`) even though `openAppDb()` catches the `openDB` rejection (#2496). `STORE_KV` creation also lacks an `objectStoreNames.contains` guard.
- `idbGet`, `idbTryGet`, and `migrateFromLocalStorage` use `idb`'s shorthand `db.get(STORE_NAME, key)`, which creates a `readonly` transaction whose `tx.done` is never passed to `Promise.all` (`isWrite && tx.done` is `false`), leaking `AbortError: AbortError` whenever the browser aborts an in-flight read transaction (#2498, #2496).

## What Changes

- `lib/idb/db.ts`:
  - In `migrateFromLocalStorage()`, capture `const done = tx.done; done.catch(() => {});` immediately after opening the `readwrite` transaction and `await done` instead of `await tx.done`.
  - In `openAppDb()`, accept `transaction` as the 4th argument of `upgrade(db, oldVersion, _newVersion, transaction)`, immediately attach `transaction.done.catch(() => {});`, and guard `STORE_KV` creation with `if (!db.objectStoreNames.contains(STORE_KV))`.
  - Add an internal `idbReadKey(db, key)` helper that opens a `readonly` transaction, attaches `tx.done.catch(() => {})`, and awaits `tx.store.get(key)`, replacing all three `db.get(STORE_NAME, key)` shorthand calls (`idbGet`, `idbTryGet`, `migrateFromLocalStorage`).
- Tests:
  - Failing-first Vitest regression tests in `lib/idb/db.test.ts` for concurrent `migrateFromLocalStorage()` abort, `openAppDb()` upgrade exception, and aborted `readonly` `idbGet()`.
  - Deterministic seeded property/invariant tests in `lib/idb/db.invariant.test.ts` exercising hundreds of generated sequences of reads, writes, migrations, and transaction aborts against the zero-unhandled-rejection and state-preservation invariants.

## Capabilities

### Modified Capabilities

- `local-data-and-backup`: require every IndexedDB transaction in `lib/idb/db.ts` (upgrade, read, and migration) to observe `tx.done` so aborted transactions never emit unhandled promise rejections, and guard `STORE_KV` creation idempotently.

## Also touches

- Review and quiz screens (home): no UI change, because only the IndexedDB storage helper in `lib/idb/db.ts` changes; eliminates unhandled `AbortError` rejections during `/` mount.
- Pokédex, Pasture, Stats, Journey, Settings, What's new: no change, because none of these surfaces changes behaviour or copy.
- Guest mode (localStorage): same localStorage fallback rules and stored shapes; aborted IndexedDB reads and migrations now fall back cleanly without leaking unhandled rejections.
- Cloud sync and database migrations (D1/Supabase): no change, because no table, schema, or sync leg changes.
- Superuser mode and QA-seed scenarios: no change, because superuser flags and QA-seed data are unaffected.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no change, because no user-visible strings are added or modified.
- Push notifications and the service worker (offline): no change, because `app/sw.ts` and `lib/pwa/offlineStore.ts` use raw `indexedDB` directly and already guard `STORE_KV` with `objectStoreNames.contains`.
- Sign-in, privacy notice and sub-processors: no change, because auth and telemetry policies are unchanged.
- Accessibility (keyboard, screen reader, reduced motion): no change, because no DOM or UI changes.
- README screenshots: no change, because no visual surface changes.
- Changelog fragments and the release: one `fixed` fragment in `changelog.d/unreleased/` (patch release).
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- `#2497` (`POKE-MEMORY-D`, external WordPress multipart scanner probes to `POST /_not-found/page`) and `#2499` (`POKE-MEMORY-C`, upstream `@better-auth/core` `globalThis.Deno?.env.toObject()`), both closed separately.
- Changes to `lib/pwa/offlineStore.ts` or `app/sw.ts`, which do not use the `idb` wrapper library.
- Adding Sentry `ignoreErrors` filters (we fix the real unhandled rejection source instead of masking it).

## Owner decisions

- 28 December 2026: implement a single OpenSpec-tracked `[Fixer]` PR targeting `qa` to fix both `#2498` and `#2496` in `lib/idb/db.ts` with failing-first regression tests, deterministic seeded invariant tests, and a local mutation check.

## Removes

Nothing, because the three `db.get(STORE_NAME, key)` shorthand calls are replaced in-place by the internal `idbReadKey(db, key)` helper and no public export or behaviour is removed.

## Clarifications

None needed on 28 December 2026: `#2498` and `#2496` were reproduced against `origin/qa` and `origin/main` before implementation.
