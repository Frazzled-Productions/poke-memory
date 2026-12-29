## Why

PR #2500 replaced `db.get()` shorthand calls in `lib/idb/db.ts` with `idbReadKey`, attaching `done.catch(() => {})` to `tx.done` before returning `tx.store.get(key)`. A follow-up review by Karasu flagged a real edge case at `lib/idb/db.ts:103`: if `tx.store.get(key)` resolves and the `readonly` transaction then aborts so `tx.done` rejects afterwards, `idbReadKey` returns the resolved value while the `done.catch(() => {})` guard silently discards the completion error.

As a result, `idbGet` returns a value from an aborted transaction and leaves the key enabled instead of returning `null` and isolating that key, and `idbTryGet` skips its retry instead of retrying or reporting `{ status: "failed" }`.

## What Changes

- `lib/idb/db.ts`: in `idbReadKey`, keep the immediate `done.catch(() => {})` guard so no unhandled rejection can leak, and await both `tx.store.get(key)` and `done` before returning the value.
- `lib/idb/db.test.ts`: add failing-first regression tests where `tx.store.get(key)` resolves before `tx.done` rejects, verifying `idbGet` returns `null` and isolates only that key, `idbTryGet` retries and exhausts retries on repeated late aborts, and zero `unhandledRejection` events fire.
- `lib/idb/db.invariant.test.ts`: extend the deterministic seeded invariant suite to include late-aborting `readonly` transactions where `get` resolves before `tx.done` rejects.

## Capabilities

### Modified Capabilities

- `local-data-and-backup`: require `idbReadKey` to await both the `get` request and `tx.done` completion before returning, while keeping the immediate `done.catch(() => {})` guard.

## Also touches

- Review and quiz screens (home): no UI change, because only `idbReadKey` in `lib/idb/db.ts` changes.
- Pokédex, Pasture, Stats, Journey, Settings, What's new: no change, because none of these surfaces changes behaviour or copy.
- Guest mode (localStorage): `idbGet` now properly falls back to localStorage and isolates the key when a `readonly` transaction aborts after `get` resolves.
- Cloud sync and database migrations (D1/Supabase): no change, because no table, schema, or sync leg changes.
- Superuser mode and QA-seed scenarios: no change, because superuser flags and QA-seed data are unaffected.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no change, because no user-visible strings are added or modified.
- Push notifications and the service worker (offline): no change, because `app/sw.ts` and `lib/pwa/offlineStore.ts` do not use `idbReadKey`.
- Sign-in, privacy notice and sub-processors: no change, because auth and telemetry policies are unchanged.
- Accessibility (keyboard, screen reader, reduced motion): no change, because no DOM or UI changes.
- README screenshots: no change, because no visual surface changes.
- Changelog fragments and the release: one `fixed` fragment in `changelog.d/unreleased/`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Write transactions (`idbSet`, `idbTrySet`, `idbTryDelete`, `migrateFromLocalStorage`), which already await `tx.done`.
- `lib/pwa/offlineStore.ts` and `app/sw.ts`, which use raw `indexedDB` directly.

## Owner decisions

- 28 December 2026: land a clean follow-up `[Fixer]` PR targeting `qa` addressing Karasu's review finding on PR #2500 (`lib/idb/db.ts:103`).

## Removes

Nothing, because `idbReadKey` keeps its signature and immediate rejection guard while awaiting `done` before returning.

## Clarifications

None needed on 28 December 2026: Karasu's review finding on PR #2500 specifies the exact failing edge case and oracle.
