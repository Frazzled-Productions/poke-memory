## 1. D1 performance indexes and OpenSpec foundation

- [x] 1.1 Add append-only `db/d1/migrations/0005_card_reviews_perf_indexes.sql` creating `card_reviews_user_due` (`WHERE hidden_since IS NULL`) and `card_reviews_user_updated`; verified by `npx wrangler d1 migrations apply DB --local` and `npx vitest run --project node lib/db lib/sync`.
- [x] 1.2 Add `changelog.d/unreleased/pr2-perf-optimisations.md` and OpenSpec change `perf-hot-paths-2026`; verified by `openspec validate perf-hot-paths-2026 --strict` and `npm run lint`.

## 2. Review hot path and swipe 60/120fps

- [x] 2.1 Refactor `components/review/useSwipeGrade.ts` to remove per-pixel `setSwipeState` updates, emit state transitions only when `(active, direction, committed)` changes, and use GPU `translate3d`; verified by render-count tests in `components/review/useSwipeGrade.test.tsx`.
- [x] 2.2 Optimise `components/review/ReviewSession.tsx` to memoise `buildSessionQueues`, read settings from state rather than inline `loadSettings()`, replace linear `.find()` calls with `cardMap`/`seedById`, and dynamically import `HigherOrLowerGame`; verified by `ReviewSession` unit tests and `e2e/practice.spec.ts`.

## 3. Eliminate per-grade IDB and parse storm

- [x] 3.1 Update `lib/review/persistence.ts`, `components/pwa/usePwaBadge.ts`, and `components/pwa/useDocumentTitleBadge.ts` to deduplicate genuinely paired same-tab `storage` + `SESSION_CHANGED_EVENT` handling (while never suppressing storage-only resets or cross-tab refreshes) and use same-tab in-memory session payloads; verified by `components/pwa/usePwaBadge.test.tsx` and `components/pwa/useDocumentTitleBadge.test.tsx`.
- [x] 3.2 Cache `"false"` as well as `"true"` in `lib/pasture/usePastureMasteryState.ts` and add a read cache in `lib/gradelog/persistence.ts` with `BroadcastChannel` + `storage` invalidation and atomic IDB `readwrite` mutations so concurrent tabs never clobber each other; verified by unit tests in `lib/gradelog/persistence.test.ts` and `components/usePastureMasteryState.test.tsx`.

## 4. Service Worker IDB bypass and precache slimming

- [x] 4.1 Add an in-memory `hasOfflinePack` fast path in `app/sw.ts` (initialised lazily via store count, invalidated via SW message on pack change) so non-pack users bypass IndexedDB on `/sprites/*` and `/cries/*`; verified by `npm run build` and `scripts/build-sw.test.mjs`.
- [x] 4.2 Exclude `generated-locale-names.json` from precaching in `scripts/build-sw.mjs` so it loads via runtime SWR; verified by `scripts/build-sw.test.mjs` and `npm run build`.

## 5. Sync waterfall, incremental pulls, and batched per-grade pushes

- [x] 5.1 Fold regional prefs into `pullUserSettingsRow` in `lib/sync/settings.ts`, add optional `sinceUpdatedAt` to `pullSession` (`lib/sync/cloud.ts`), and parallelise independent reads in `lib/sync/pullAndMerge.ts` with `Promise.all` (using safe incremental `card_reviews` cursors and full parallel `grade_log` reconciliation merged atomically via `mergeGradeLogAtomic` inside the serialised IDB `readwrite` transaction); verified by `lib/sync/pullAndMerge.test.ts`, `lib/gradelog/persistence.test.ts`, `components/sync/undoHoldAcceptance.test.tsx`, and `lib/db/perfIndexes.test.ts`.
- [x] 5.2 Batch multi-card drains in `lib/sync/usePerGradeSync.ts` via `pushCardBatch` chunked into `<= 200`-row batches with `23514` per-row fallback; verified by `components/sync/usePerGradeSync.test.tsx` and `lib/db/perfIndexes.test.ts`.

## 6. Page/component memoisation, Pasture rAF cleanup, CLS, and root contexts

- [x] 6.1 Memoise `enrichedPokemon` in `app/pokedex/page.tsx` and filtered items in `components/pokedex/PokedexFiltered.tsx`; cache static `Intl.DateTimeFormat` instances in `lib/utils/format-date.ts`; verified by `lib/utils/format-date.test.ts` and Pokédex tests.
- [x] 6.2 Cancel off-screen/hidden `requestAnimationFrame` loops in `components/pasture/useIdleBehaviour.ts`, memoise Pasture derivations and `PasturePokemon` (`app/pasture/page.tsx`, `components/pasture/PasturePokemon.tsx`), and compute `firstSeenLabel` lazily; verified by `components/pasture/useIdleBehaviour.test.tsx` and `e2e/pasture.spec.ts`.
- [x] 6.3 Memoise Stats derivations (`app/stats/page.tsx`), cache `ReviewHeatmap` bounds on mouse enter (`components/stats/ReviewHeatmap.tsx`), pass `include: ["mastery"]` on Journey (`app/journey/page.tsx`), gate duplicate Stats/Journey `pullSession` calls on staleness, and dynamically import Settings QA/modal panels (`app/settings/page.tsx`); verified by page unit tests and `npm run check:bundle`.
- [x] 6.4 Eliminate post-hydration CLS in `components/onboarding/PwaInstallNudge.tsx` and `components/review/StreakBadge.tsx`, and memoise all 6 root context provider values (`AuthContext`, `SuperuserContext`, `DashboardSnapshotContext`, `FavouriteThemeProvider`, `SeedContext`, `PokemonLocaleContext` with `e.key` filtering); verified by component unit tests.

## 7. Full verification gates

- [x] 7.1 Run `npx vitest run --project node lib/db lib/sync`, `npx wrangler d1 migrations apply DB --local`, `npm run pre-pr`, `openspec validate perf-hot-paths-2026 --strict`, `PERF_BUDGET=1 npx playwright test e2e/perf-budget.spec.ts --project=chromium --project=mobile-safari`, and `npx playwright test e2e/practice.spec.ts e2e/pokedex.spec.ts e2e/pasture.spec.ts --project=chromium --project=mobile-safari`.
