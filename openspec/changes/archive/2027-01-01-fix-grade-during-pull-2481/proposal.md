## Why

In `lib/sync/pullAndMerge.ts`, `pullAndMerge` reads the local session once at the start of the pull (to decide whether an incremental `card_reviews` cursor is safe and to guard against unseen IndexedDB progress), then awaits the parallel network and seed wave (`pullSession`, `pullUserSettingsRow`, `loadSeed`, `pullStreak`, `pullGradeLog`, `pullPushSubscriptionCount`) and any tombstone full re-fetch. Before this fix, it merged the cloud rows into that earlier pre-pull snapshot and called `saveSession`, overwriting any local grade saved while the pull was in flight (issue #2481).

Although the grade stayed in the pending push queue and reached the cloud, the device reverted to the card's pre-grade state until a later pull, allowing the card to be offered again.

## What Changes

- `lib/idb/db.ts`: add `idbUpdateKey`, which aborts the `readwrite` transaction cleanly if the `compute` callback throws or returns `abort`.
- `lib/review/persistence.ts`: add `enqueueSessionMutation` (shared by `saveSession`, `replaceSession`, and `mergeSessionAtomic`) and `mergeSessionAtomic`, which re-reads the latest persisted session, computes the merge synchronously, and writes it back inside one serialised IndexedDB `readwrite` transaction (with the existing `pageIsStale()`, `unseen`, and no-IDB/disabled-IDB `localStorage` fallback guards). Propagate `merge` callback errors without retrying on different data, and abort without disabling IndexedDB, writing stale `localStorage`, or advancing cursors when the transactional IndexedDB read or commit fails on an IndexedDB-capable browser.
- `lib/sync/cloud.ts`: add pure helper `findInFlightGradedKeys(before, after)` to detect cards whose review state changed locally while the pull was in flight, and accept an optional `protectedKeys` set in `mergeCloudIntoLocalSilent` so those cards keep their fresh local state even under clock skew or in-step learning touches while untouched cards still merge cloud updates normally.
- `lib/sync/pullAndMerge.ts`: keep the initial `readSession()` as `baselineSession` (and clear it on tombstone reset), then merge and save via `mergeSessionAtomic` after all network, seed, and tombstone awaits, computing `wasColdLoad`, `preMergeCards`, and `inFlightGradedKeys` against the fresh local session.
- `lib/storage/reset.ts`: explicitly remove `KEY_REVIEW_SESSION`, `KEY_GRADE_LOG`, and `KEY_PENDING_GRADE_QUEUE` from `localStorage` in `clearLocalProgress` in addition to the `Object.keys(localStorage)` sweep so non-enumerable `Storage` implementations cannot leave pre-reset state behind for the post-tombstone atomic merge.
- `lib/sync/pullAndMerge.inflight.test.ts`, `lib/review/persistence.test.ts`, `lib/sync/sync.invariant.test.ts`, `lib/sync/pullAndMerge.test.ts`, `lib/sync/pullAndMerge.favourite.test.ts`: add red-before-green regression tests, concurrent commit-boundary tests, and deterministic seeded property/invariant tests.
- `docs/sync.md`: document the atomic fresh-session merge order and the `protectedKeys` conflict rule.

## Capabilities

### Modified Capabilities

- `cloud-sync`: require `pullAndMerge` to re-read and persist the local session atomically after all pull awaits via `mergeSessionAtomic`, and extend `mergeCloudIntoLocalSilent` to protect cards graded locally while the pull was in flight without blocking cloud updates for untouched cards.

## Also touches

- Review and quiz screens (home): no UI change, because grades made during a pull now persist cleanly through `lib/review/persistence.ts` and `lib/sync/pullAndMerge.ts`.
- Pokédex, Pasture, Stats, Journey, Settings, What's new: no change, because none of these surfaces changes layout, controls, or copy; their `saveSession` / `STORAGE_KEY` notifications remain unchanged.
- Guest mode (localStorage): no behaviour change for guests (`pullAndMerge` skips without a client or user id); `saveSession` and `replaceSession` share the in-tab mutation serialisation queue with no API change.
- Cloud sync and Supabase migrations (both projects): client-side pull merge and local persistence only; no D1/Postgres migration or schema change.
- Superuser mode and QA-seed scenarios: no change, because `superuserPaused` still suppresses cloud push-back legs while allowing reads.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no user-visible strings change; `findInFlightGradedKeys` keys by `(card_type, subject_key, locale)` so every locale's in-flight grades are preserved independently.
- Push notifications and the service worker (offline): no change, because `app/sw.ts` and pending-queue replay are untouched.
- Sign-in, privacy notice and sub-processors: no change, because auth flows and privacy disclosures are unaffected; `pageIsStale()` continues to block writes after an account switch.
- Accessibility (keyboard, screen reader, reduced motion): no change, because no DOM or UI changes.
- README screenshots: no change, because no visual surface changes.
- Changelog fragments and the release: one `fixed` fragment in `changelog.d/unreleased/2481-grade-during-pull.md`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Changing the pending-grade push queue (`usePerGradeSync`) or unload beacon (`useSyncOnUnload`).
- Changing `mergeCloudIntoLocal` or `applyCloudAuthoritative` (used for explicit full replacements, not background pulls).
- Adding any new UI surface, banner, or setting.

## Owner decisions

- 31 December 2026: Zero Known Bugs Policy prioritises fixing high-impact data-trust bug #2481 ("A grade made during a pull is overwritten on the device until the next pull") on `qa`.

## Removes

Nothing, because `readSession`, `saveSession`, `replaceSession`, and `mergeCloudIntoLocalSilent` keep their existing signatures and contracts while adding atomic merge and optional in-flight grade protection.

## Clarifications

None needed on 31 December 2026: issue #2481 documents the exact race, evidence from `e2e/auth-real.spec.ts`, and desired behaviour.
