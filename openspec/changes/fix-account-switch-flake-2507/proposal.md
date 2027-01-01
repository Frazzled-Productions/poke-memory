## Why

`components/auth/accountSwitch.test.tsx` ("a switch cut off halfway" > "loses nobody's unsent reviews, whichever write it stops at") failed intermittently under `--coverage` instrumentation and parallel CPU load (issue #2507), reading `reps: []` instead of `reps: [7]`.

Two concrete async races caused the flake:
1. `settle(id)` in `components/auth/accountSwitch.test.tsx` waited on a fixed 30 ms `setTimeout` instead of waiting for `AuthProvider` to finish guarding or resuming the switch (`window.location.reload()` or `useAuth().loading === false`). When coverage instrumentation pushed a switch past 30 ms, `settle` broke out mid-switch (between `clearIdbUserData()` and `restoreUserData()`) and read an empty IndexedDB session while leaking the unfinished switch into the next iteration.
2. `App()` in `components/auth/accountSwitch.test.tsx` launched an unawaited `loadSession()` on user sign-in while `nextLoad()` called `__resetForTests()` (which closes the open IndexedDB connection and calls `offKeys.clear()`). In `lib/idb/db.ts`, a late `InvalidStateError` from a closing connection (whether from a `versionchange` `blocking` close in production or `__resetForTests()` in tests) still called `offKeys.add(key)` after the connection was replaced, poisoning `isIdbAvailable(KEY_REVIEW_SESSION)` for the next generation so subsequent `idbSet` calls silently no-oped and `loadSession()` fell back to empty `localStorage` (`reps: []`).

## What Changes

- `lib/idb/db.ts`: track a monotonic `dbGeneration` counter incremented on `blocking()` close and `__resetForTests()`, guard `offKeys.add(key)` (in `idbGet`, `idbSet`, `idbDelete`) and the `openAppDb` failure handler so errors from a closed connection generation never poison the fresh generation, and return a per-write outcome (`"ok" | "stale" | "failed" | "skipped"`) from `idbSet` so a rejected stale-generation put is never mistaken for success.
- `lib/review/persistence.ts`: check `idbSet`'s per-write outcome in `saveSession`, retrying once on `"stale"`, falling back to `localStorage` if the current generation disables IndexedDB, and returning explicit `{ ok: false, reason: "unknown" }` with no change event whenever neither store saved durably.
- `lib/idb/db.test.ts` and `lib/review/persistence.test.ts`: add regression tests verifying that stale read/write/delete rejections after a `blocking` close do not disable keys on the new generation, that `idbSet` reports `"stale"`, and that `saveSession` only reports `{ ok: true }` after a durable write (retrying onto the new IDB generation, falling back to `localStorage` on retry failure, or failing explicitly with zero change events on repeated stale aborts).
- `components/auth/accountSwitch.test.tsx`: track `AuthProvider` settlement (`useAuth().loading`) and `App`'s `loadSession()` completion (`pendingAppRead`) deterministically; replace all fixed `setTimeout` waits in `settle` and switch-failure tests with deterministic `waitFor` assertions; await `pendingAppRead` before closing IDB in `nextLoad` / `beforeEach` / `afterEach`; add a regression test slowing `authClient.listAccounts` to 50 ms (> the old 30 ms sleep).

## Capabilities

### Modified Capabilities

- `local-data-and-backup`: require `lib/idb/db.ts` to ignore stale connection errors from a superseded `dbGeneration` so closing an old connection on `blocking` or reset never poisons `offKeys` or `idbAvailable` on the fresh generation.

## Also touches

- Review and quiz screens (home): no change, because no UI component changes.
- Pokédex, Pasture, Stats, Journey, Settings, What's new: no change, because no surface or copy changes.
- Guest mode (localStorage): `lib/idb/db.ts` now avoids spurious fallback to localStorage when a `blocking` version-change close aborts an in-flight read/write/delete on the superseded connection.
- Cloud sync and Supabase migrations (both projects): no change, because no table, schema, or sync leg changes.
- Superuser mode and QA-seed scenarios: no change, because superuser flags and QA-seed data are unaffected.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no change, because no user-visible strings change.
- Push notifications and the service worker (offline): no change, because `app/sw.ts` and `lib/pwa/offlineStore.ts` are untouched.
- Sign-in, privacy notice and sub-processors: no change, because auth flows and privacy disclosures are unchanged.
- Accessibility (keyboard, screen reader, reduced motion): no change, because no DOM or UI changes.
- README screenshots: no change, because no visual surface changes.
- Changelog fragments and the release: one `fixed` fragment in `changelog.d/unreleased/2507-account-switch-flake.md`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Changing `guardAccountSwitch`, `finishAccountSwitch`, or `AuthProvider` production behaviour.
- Changing any unrelated test files.

## Owner decisions

- 31 December 2026: Zero Known Bugs Policy prioritises fixing flaky test/IDB-race bug #2507 cleanly from first principles on `qa`.

## Removes

All four arbitrary `setTimeout` waits in `components/auth/accountSwitch.test.tsx`, because deterministic `waitFor` synchronisation on `AuthProvider` completion (`loading` / `reload`) and `pendingAppRead` makes them unnecessary.

## Clarifications

None needed on 31 December 2026: issue #2507 documents the exact failing suite, failure signature (`reps: []`), and requirement to replace elapsed-time waiting with completion-based synchronisation.
