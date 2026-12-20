# Deterministic property and invariant tests for pure logic

## Why

Example-based unit tests cover individual scenarios across Poké Memory's pure logic modules, but subtle state-machine, ordering, boundary, and merge invariants (such as FSRS healing, session queue daily-cap isolation, streak-protection token bounds, sync partial-order transitivity, and cross-module mastery parity) can regress on combinations of inputs no hand-written fixture anticipated. Adding a tiny, zero-dependency seeded property-test helper and deterministic invariant suites exercises 500+ generated inputs per contract in ~1 second without adding any runtime or dev dependencies.

## What Changes

- **Zero-dependency property-test helper** (`lib/testing/property.ts`, ~65 lines): deterministic 32-bit Mulberry32 PRNG (`createRng`) and `checkProperty({ iterations, seed }, gen, prop)` that includes the exact seed, 0-based iteration index, and formatted generated input on every failure. Covered to 100% by `lib/testing/property.test.ts`.
- **Eight deterministic invariant suites** (37 properties, 500 to 800 generated inputs each, ~19,900 generated cases total, zero `Date.now()` or `Math.random()` usage):
  - `lib/srs/scheduler.invariant.test.ts`: multi-step FSRS state validity/finiteness/monotonicity, corrupted-state healing, graduated Hard/Good/Easy ordering and lapse behaviour, `previewIntervals` formatting, exact graduation intervals, invalid-grade `RangeError`.
  - `lib/srs/typedEntryGrade.invariant.test.ts`: `levenshtein` metric axioms, `normaliseInput` idempotence and separator/case/gender-symbol invariance, `gradeTypedAnswer` grade and edit-distance bounds.
  - `lib/cards/subjectKey.invariant.test.ts`: injective round-trips for species and edge subject keys, malformed-input rejection, app/DB card-type bijection.
  - `lib/streak/streak.invariant.test.ts`: `computeStreak`/`computeLongestStreak` permutation and duplicate invariance plus grace-window rules, `mergeStreak` semilattice laws, `applyProtectionStep` balance/cap/idempotence/all-or-nothing spend invariants, `validateStreakProtection` defensive parsing and idempotence.
  - `lib/review/session.invariant.test.ts`: `stableShuffleForDay` determinism and permutation integrity, `buildSessionQueues` daily caps, queue disjointness, locale isolation, scope-counter invariance, priority-species ordering, `countDueTomorrow`/`countNewTomorrow` bounds, and `reconcileHiddenState` idempotence and bounded snooze shifts.
  - `lib/stats/stats.invariant.test.ts`: `addDaysToIsoDate`/`daysBetweenIsoDates` group laws, `computeStats` partition/generation/forecast/struggling invariants and cross-module parity with `filterMastered` and `masteredSpeciesIds` (including `forceAllMastered` and non-English locales), `computeAccuracySparkline` vs `computeRollingAccuracy` exact consistency, `computeRecords` bounds.
  - `lib/sync/sync.invariant.test.ts`: `isFurtherOn` strict partial order, `planSignedInRestore` pre-reset and no-regression guards, `toCloudRows`/`mergeCloudIntoLocal` sync-safety normalisation, `mergeRemovedLocales`/`mergeLearnedLocales` English-retention and tombstone laws, `deepEqual` key-order-insensitive equivalence, `compareSemver` total order, `isBackupFile` round-trip/corruption checks, `validateOnboarding`/`resolveActiveLocale` defensive coercion.
  - `lib/pokemon/selection-and-filter.invariant.test.ts`: `pickDistractors`/`pickMcDistractors`/`buildMcOptions` determinism, uniqueness, and same-gen priority, `sortPokemon` purity/idempotence/total order, `filterPokemon` monotonicity and `parseFilters` safety, Higher-or-Lower `pickPair`/`shufflePair`/`scoreGuess` rules, `assignAnchors` input-order invariance and favourite pinning.

No product behaviour, schema, or dependency changes occur, so this change sets `skip_specs: true` with no `specs/` folder per `openspec/config.yaml`.

## Verification Oracle

All checks below must exit 0 with `package.json` and `package-lock.json` unmodified (`git diff -- package.json package-lock.json` empty):

1. `npx vitest run --project node lib/testing/property.test.ts lib/srs/scheduler.invariant.test.ts lib/srs/typedEntryGrade.invariant.test.ts lib/cards/subjectKey.invariant.test.ts lib/streak/streak.invariant.test.ts lib/review/session.invariant.test.ts lib/stats/stats.invariant.test.ts lib/sync/sync.invariant.test.ts lib/pokemon/selection-and-filter.invariant.test.ts` (9 files, 43 tests passed, wall-clock under 2s, identical results across `TZ=Pacific/Kiritimati` and `TZ=America/Los_Angeles`).
2. `npm run pre-pr` (lint incl. em-dash gate, typecheck, build, full vitest suite, global coverage floor, and >=90% diff coverage on `lib/testing/property.ts`).
3. `openspec validate pure-logic-invariant-tests --strict` exits 0.

## Also touches

- **Review and quiz screens (home), Pokédex, Pasture, Stats, Journey, Settings, What's new:** no change, because no UI or app code changes; their underlying pure logic modules gain invariant test coverage only.
- **Guest mode (localStorage):** no change, because tests run purely in Node without storage side effects.
- **Cloud sync and Supabase / D1 migrations (both projects):** no change, because no sync runtime code or migrations are edited; sync pure merge helpers gain invariant test coverage only.
- **Superuser mode and QA-seed scenarios:** no change; the `forceAllMastered` axis is exercised by the stats/pasture/badge parity invariants.
- **Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale):** no change to catalogues or UI copy; locale isolation and locale-merge invariants exercise all four supported locales.
- **Push notifications and the service worker (offline):** no change, because neither push delivery nor service-worker code is touched.
- **Sign-in:** no change, because auth code is untouched.
- **Privacy notice and sub-processors:** no change, because no telemetry, dependencies, or data handling change.
- **Accessibility (keyboard, screen reader, reduced motion):** no change, because no UI markup or styles change.
- **README screenshots:** no change, because no visual surface changes.
- **Changelog fragments and the release:** no fragment; the PR carries the `no-changelog` label because this is an internal test-only addition with no user-facing behaviour change.
- **CI and GitHub Actions:** no workflow files change; existing `ci.yml` (`test` / `vitest --changed`) and `coverage.yml` automatically pick up the new `lib/**/*.test.ts` files and `lib/testing/property.ts`.

## Out of scope

- Adding external property-testing packages (such as `fast-check`) or modifying `package.json` / `package-lock.json`.
- Changing production logic behaviour where invariants already match documented contracts.
- React component / jsdom property tests or Playwright E2E tests.

## Owner decisions

- 21 and 23 October 2026: OpenSpec applies to every change, and no-behaviour changes set `skip_specs: true` with no `specs/` folder (`openspec/config.yaml`).
- 3 June 2026: No em dashes anywhere in authored text (`scripts/check-no-em-dash.mjs`).

## Removes

Nothing, because this change only adds deterministic invariant test coverage alongside existing unit tests.

## Clarifications

- 2026-12-20: No product bugs were uncovered across ~19,900 generated inputs; two initial test-expectation mismatches (in-step `dueDate` staying unchanged during learning steps, and `struggling[].easeFactor` ordering ascending as the inverse of FSRS difficulty) matched documented contracts and were encoded accurately in the invariants.
- 2026-12-20: Sets `skip_specs: true` (no `specs/` delta) and carries the `no-changelog` PR label, following the archived `migration-data-preservation-test` precedent for test-only additions.
