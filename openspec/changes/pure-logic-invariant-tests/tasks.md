## 1. Zero-dependency property-test helper

- [x] 1.1 Add `lib/testing/property.ts` (~65 lines) with deterministic Mulberry32 PRNG (`createRng`) and `checkProperty({ iterations, seed }, gen, prop)` printing exact seed, iteration index, and formatted input on every failure, with zero npm dependencies added. Verified by: `npx vitest run --project node lib/testing/property.test.ts` (6 passed, 100% line coverage in diff-coverage gate) and `git diff -- package.json package-lock.json` empty.
- [x] 1.2 Add `lib/testing/property.test.ts` verifying determinism, generator bounds, default iteration count, and exact failure reporting for false returns, thrown errors, non-finite numbers, and unserialisable inputs. Verified by: 6/6 tests green in ~22ms.

## 2. Deterministic pure logic invariant suites

- [x] 2.1 Add `lib/srs/scheduler.invariant.test.ts` (5 properties, 500 iterations each) covering multi-step FSRS transitions, corrupted-state healing, graduated interval ordering, `previewIntervals`, exact graduation intervals, and invalid-grade rejection. Verified by: 5/5 tests green (~280ms).
- [x] 2.2 Add `lib/srs/typedEntryGrade.invariant.test.ts` (4 properties, 500 to 600 iterations each) covering `levenshtein` metric axioms, `normaliseInput` idempotence/noise invariance, and `gradeTypedAnswer` grading rules. Verified by: 4/4 tests green (~57ms).
- [x] 2.3 Add `lib/cards/subjectKey.invariant.test.ts` (4 properties, 500 to 600 iterations each) covering species/edge key codec round-trips, malformed-input rejection, and app/DB card-type bijection. Verified by: 4/4 tests green (~65ms).
- [x] 2.4 Add `lib/streak/streak.invariant.test.ts` (4 properties, 500 to 600 iterations each) covering `computeStreak`/`computeLongestStreak`, `mergeStreak` semilattice laws, `applyProtectionStep` multi-day state machine, and `validateStreakProtection` defensive parsing. Verified by: 4/4 tests green (~691ms).
- [x] 2.5 Add `lib/review/session.invariant.test.ts` (3 properties, 500 to 600 iterations each) covering `stableShuffleForDay`, `buildSessionQueues`, `countDueTomorrow`/`countNewTomorrow`, and `reconcileHiddenState`. Verified by: 3/3 tests green (~283ms).
- [x] 2.6 Add `lib/stats/stats.invariant.test.ts` (4 properties, 500 to 600 iterations each) covering ISO date arithmetic group laws, `computeStats` partitions and cross-module parity with `filterMastered`/`masteredSpeciesIds`, sparkline vs rolling accuracy consistency, and `computeRecords`. Verified by: 4/4 tests green (~448ms).
- [x] 2.7 Add `lib/sync/sync.invariant.test.ts` (8 properties, 500 to 800 iterations each) covering `isFurtherOn`, `planSignedInRestore`, `toCloudRows`/`mergeCloudIntoLocal`, `mergeRemovedLocales`/`mergeLearnedLocales`, `deepEqual`, `compareSemver`, `isBackupFile`, and `validateOnboarding`/`resolveActiveLocale`. Verified by: 8/8 tests green (~218ms).
- [x] 2.8 Add `lib/pokemon/selection-and-filter.invariant.test.ts` (5 properties, 500 iterations each) covering distractors/multiple-choice options, `sortPokemon`, `filterPokemon`/`parseFilters`, Higher-or-Lower minigame rules, and Pasture `assignAnchors`. Verified by: 5/5 tests green (~196ms).

## 3. Verification and gates

- [x] 3.1 Verify clock/timezone independence and absence of `Date.now()` / `Math.random()` across all new files. Verified by: invariant suite green under `TZ=Pacific/Kiritimati` and `TZ=America/Los_Angeles`, and grep for `Date.now` / `Math.random` returning 0 matches.
- [x] 3.2 Run `openspec validate pure-logic-invariant-tests --strict`, `npm run pre-pr` (lint, em-dash, typecheck, build, full vitest suite, coverage floor, diff coverage), and confirm `package.json` and `package-lock.json` are untouched. Verified by: all commands exit 0.
