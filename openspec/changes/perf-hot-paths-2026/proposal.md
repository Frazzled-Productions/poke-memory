## Why

A performance audit of `origin/qa` (`f5a931c3`) identified critical hot-path bottlenecks causing frame drops, main-thread stalls, redundant network waterfalls, unnecessary D1 full-table scans, background battery drain, and post-hydration layout shift:

- Swiping a card in Practice calls `setSwipeState` on every `pointermove` pixel, triggering 60-120Hz full `ReviewSession` re-renders and synchronous queue rebuilds.
- Each card grade triggers 4-6 redundant IndexedDB session parses (`usePwaBadge`, `useDocumentTitleBadge`, `usePastureMasteryState`) and 3 full `grade_log` reads/parses.
- `pullAndMerge` executes 6 sequential fetch stages, queries `user_settings` twice, and re-downloads full `card_reviews` and `grade_log` corpora on every sync; `usePerGradeSync` fires N separate HTTP requests when draining multiple cards; `card_reviews` lacks `(user_id, due_date)` and `(user_id, updated_at)` D1 indexes.
- `app/sw.ts` opens IndexedDB on every `/sprites/*` and `/cries/*` fetch even when no offline pack is installed, and `scripts/build-sw.mjs` precaches 219 KB of `generated-locale-names.json` for every visitor.
- Pasture runs up to 10 continuous 60/120Hz `requestAnimationFrame` loops when off-screen or hidden, allocates `Intl.DateTimeFormat` per Pokémon render, and rebuilds unmemoised derivations; Pokédex, Stats, Journey, Settings, and 6 root contexts perform avoidable work on every render; `PwaInstallNudge` and `StreakBadge` cause post-hydration CLS.

## What Changes

- **Review hot path and swipe 60/120fps**: `components/review/useSwipeGrade.ts` removes per-pixel React state churn (updating state only on `(active, direction, committed)` transitions and promoting GPU compositing via `translate3d`); `components/review/ReviewSession.tsx` memoises `buildSessionQueues`, reads settings from state, replaces linear `.find()` scans with `cardMap`/`seedById` lookups, and dynamically imports `HigherOrLowerGame`.
- **Per-grade IDB and parse elimination**: `lib/review/persistence.ts` exposes a clean cache/event path; `components/pwa/usePwaBadge.ts` and `components/pwa/useDocumentTitleBadge.ts` deduplicate genuinely paired same-tab `storage` + `SESSION_CHANGED_EVENT` updates while keeping storage-only resets and cross-tab refreshes live; `lib/pasture/usePastureMasteryState.ts` caches `"false"` as well as `"true"`; `lib/gradelog/persistence.ts` adds a read cache invalidated via `BroadcastChannel` and `storage` events while serialising IDB mutations through atomic `readwrite` transactions.
- **Service Worker and precache**: `app/sw.ts` caches an in-memory `hasOfflinePack` boolean so non-pack users bypass IndexedDB immediately on `/sprites/*` and `/cries/*` fetches (invalidated via SW message on pack updates); `scripts/build-sw.mjs` excludes `generated-locale-names.json` from precache so it is fetched via runtime SWR on demand.
- **Sync waterfall and D1 indexes**: `db/d1/migrations/0005_card_reviews_perf_indexes.sql` adds `card_reviews_user_due` (partial index `WHERE hidden_since IS NULL`) and `card_reviews_user_updated`; `lib/sync/settings.ts` folds regional prefs into `pullUserSettingsRow`; `lib/sync/cloud.ts` supports incremental `sinceUpdatedAt` cursor filtering and chunks `pushCardBatch` into `<= 200`-row batches; `lib/sync/pullAndMerge.ts` parallelises independent read legs with `Promise.all` (using incremental `card_reviews` pulls when safe and full `grade_log` reconciliation merged atomically via `mergeGradeLogAtomic` inside the same IDB `readwrite` transaction as append/undo); `lib/sync/usePerGradeSync.ts` batches multi-card drains into chunked upserts with `23514` per-row fallback.
- **Page, component, CLS, and context memoisation**: `app/pokedex/page.tsx`, `components/pokedex/PokedexFiltered.tsx`, `lib/utils/format-date.ts`, `app/pasture/page.tsx`, `components/pasture/PasturePokemon.tsx`, `components/pasture/useIdleBehaviour.ts`, `app/stats/page.tsx`, `components/stats/ReviewHeatmap.tsx`, `app/journey/page.tsx`, `app/settings/page.tsx`, `components/onboarding/PwaInstallNudge.tsx`, `components/review/StreakBadge.tsx`, and the 6 root contexts (`AuthContext`, `SuperuserContext`, `DashboardSnapshotContext`, `FavouriteThemeProvider`, `SeedContext`, `PokemonLocaleContext`).

## Capabilities

### Modified Capabilities

- `cloud-sync`: support incremental `sinceUpdatedAt` card cursor pulls, keep full parallel `grade_log` reconciliation, fold regional prefs into `pullUserSettingsRow`, parallelise independent pull legs in `pullAndMerge`, chunk multi-card drains in `usePerGradeSync` / `pushCardBatch` (`<= 200` rows per batch) with `23514` fallback, gate duplicate Stats/Journey `pullSession` calls on staleness, and add D1 performance indexes on `card_reviews`.
- `pwa-and-whats-new`: exclude `generated-locale-names.json` from the SW precache manifest, bypass IndexedDB on sprite/cry fetches when no offline pack is installed, deduplicate same-tab due-count badge recalculations via the cached due count, and render `PwaInstallNudge` as a floating overlay to avoid post-hydration CLS.

## Also touches

- Review and quiz screens (home): eliminates per-pixel swipe re-renders, memoises session queues and lookups, dynamically imports `HigherOrLowerGame`, and reserves `StreakBadge` milestone line height.
- Pokédex: memoises `enrichedPokemon` in `app/pokedex/page.tsx` and filtered results in `PokedexFiltered.tsx` (visual changes and `PokedexGrid.tsx` stay out of scope).
- Pasture: cancels off-screen/hidden `requestAnimationFrame` loops in `useIdleBehaviour`, memoises Pasture derivations and `PasturePokemon`, and caches `Intl.DateTimeFormat` instances.
- Stats: memoises chart/heatmap derivations, caches `ReviewHeatmap` bounds on mouse enter, and gates duplicate `pullSession` calls on staleness.
- Journey: scopes `DashboardSnapshotProvider` to `include: ["mastery"]`, memoises derived state, and gates duplicate `pullSession` calls on staleness.
- Settings: dynamically imports QA-seed and modal components (`QaSeedSection`, `KnownPokemonQuiz`, `FeedbackModal`, dialogs) and replaces inline `loadSyncStatus()` reads with reactive state.
- What's new: no change, because no What's new component or parser changes.
- Guest mode (localStorage): keeps all localStorage formats and offline semantics intact; avoids redundant reads/parses and caches grade logs in memory.
- Cloud sync and D1 migrations: adds append-only `db/d1/migrations/0005_card_reviews_perf_indexes.sql`, folds regional prefs into the settings read, parallelises pull legs, enables incremental pulls, and batches multi-card per-grade pushes.
- Superuser mode and QA-seed scenarios: honours all superuser flags and write-guards; memoises `SuperuserContext` value and lazy-loads `QaSeedSection`.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no catalogue keys change; `generated-locale-names.json` moves from SW precache to runtime SWR so all locales continue to work identically.
- Push notifications and the service worker (offline): bypasses IDB on sprite/cry fetches when no pack is stored and shrinks initial SW precache; push delivery and offline pack serving are preserved.
- Sign-in, privacy notice and sub-processors: no change, because auth flows and privacy policies are unchanged.
- Accessibility (keyboard, screen reader, reduced motion): preserves all existing semantics and keyboard/reduced-motion behaviour; `PwaInstallNudge` remains accessible as a floating region.
- README screenshots: no change, because no visible layout or copy changes on the screenshot surfaces.
- Changelog fragments and the release: adds one `changed` fragment in `changelog.d/unreleased/pr2-perf-optimisations.md` (patch release).
- CI and GitHub Actions: no change, because no workflow file is modified.

## Out of scope

- Security headers, `public/_headers` (including immutable cache headers for `/sprites/*` and `/cries/*`), CSP, CSRF, API body limits, and dependency upgrades (owned exclusively by parallel PR 1).
- Visual craft, contrast tokens, typography, `PokedexGrid.tsx`, `SwipeHint.tsx`, and message catalogue updates (owned exclusively by parallel PR 3).
- Changes to `local-data-and-backup` OpenSpec capability (avoids overlap with unarchived changes on `qa`).

## Owner decisions

- 28 December 2026: execute the 3-PR zero-overlap overnight upgrade plan from `audit.md`, keeping PR 2 strictly within its disjoint file and OpenSpec capability ownership (`cloud-sync`, `pwa-and-whats-new`).

## Removes

- Removes duplicate `pullRegionalPrefs` HTTP round-trip inside `pullAndMerge` (folded into `pullUserSettingsRow`; `pullRegionalPrefs` export remains for compatibility).
- Removes per-pixel `offsetX`/`offsetY` React state churn in `useSwipeGrade`.
- Removes `generated-locale-names.json` from the SW precache manifest (served via runtime SWR instead).

## Clarifications

None needed on 28 December 2026: all targets and disjoint ownership boundaries are specified in `audit.md`.
