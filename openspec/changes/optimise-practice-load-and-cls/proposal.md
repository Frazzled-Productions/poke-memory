## Why

The December 2026 audit of `pokememory.com` (`poke-memory-100x-audit.md`) measured a 1.66 s delay before `generated-core.json` and `generated-chains.json` started downloading, 468 KB of initial JSON transfer competing with 11 speculative RSC route prefetches, a 5.67 s cold first-sprite finish (259 ms warm), raw PNG requests during decode-ahead on Retina and standard screens, and initial layout shifts (0.028 cold, 0.043 warm) caused by the onboarding dialog, header chrome, footer unmount, and loading skeleton.

Optimising in place on Cloudflare (Option A) keeps FSRS scheduling, multi-locale support, offline PWA caching, PokéAPI attribution, and UK statutory disclosure intact while bringing Practice load times and CLS well within the 100x target budgets.

## What Changes

- Preload `/pokemon-data/generated-core.json` (`fetchPriority="high"`) and `/pokemon-data/generated-chains.json` from `<head>` in `app/layout.tsx` with `crossOrigin="anonymous"` matching `credentials: "same-origin"` in `lib/pokemon/seed-async.ts`.
- Start `loadSession()` on mount in `ReviewSession` in parallel with seed loading rather than waiting serially for `seedData`.
- Defer `loadFlavorTexts()` (1.35 MB uncompressed) until idle after the first card is ready (still warmed immediately on card reveal) and set `prefetch={false}` on secondary shell, navigation, footer, sidebar, and onboarding `<Link>` elements.
- Persist a validated, TTL-bounded WebP boot sprite hint (`poke-memory:boot-sprite-hint:v1`) for the active Practice card and preload it (plus DPR-matched favourite mascot/watermark sprites) in the inline `<head>` boot script, rejecting expired or future-dated timestamps (> 60 s ahead).
- Resolve decode-ahead and lookahead `img.decode()` URLs through DPR-aware WebP width snapping (`resolveResponsiveSpriteWidth`, matching `next/image` `1x` / `2x` `srcSet` candidates), fix `newQueue.slice(0, 2)` lookahead preloading, and warm GPU decode proactively in `SpritePreloader`.
- Eliminate initial CLS: reserve explicit square sprite geometry and `grid-rows-2` tracks in `SpritePicker`, use distinct React keys between the `ReviewSession` skeleton and `ReviewCardLayout`, keep `Footer` hidden pre-mount while retaining SSR HTML disclosure, reserve fixed header and mobile `StreakBadge` heights, restore the saved favourite synchronously in `FavouriteThemeProvider`, and gate `FirstVisitOnboardingModal` render until auth resolves.

## Capabilities

### Modified Capabilities

- `review-session`: early seed preloading and parallel session read, deferred flavour-text fetch, DPR-matched WebP decode-ahead and `newQueue` lookahead, validated boot sprite hint preloading, zero speculative RSC prefetches, and zero-CLS card/skeleton geometry.
- `settings-onboarding-and-i18n`: `FirstVisitOnboardingModal` waits until auth resolves before opening so the guest storage section never shifts an open dialog; `FavouriteThemeProvider` restores the saved favourite synchronously for mascot/watermark stability while retaining async palette-fix application.

## Also touches

- Review and quiz screens (home): changed as described above (early seed preload, parallel IDB load, deferred flavour text, DPR-matched WebP decode and boot hint, `newQueue.slice(0, 2)` lookahead, explicit square sprite dimensions, `grid-rows-2` on `SpritePicker`, zero-CLS skeleton and `StreakBadge`).
- Pokédex: `SpritePreloader` used in `PokemonDetailDisclosure` now also warms DPR-matched WebP GPU decode for evo-chain nodes; secondary nav links to `/pokedex` use `prefetch={false}`.
- Pasture: no behaviour change, because only nav links to `/pasture` set `prefetch={false}`.
- Stats: no behaviour change, because only nav and sidebar links to `/stats` set `prefetch={false}`.
- Journey: no behaviour change, because only nav links to `/journey` set `prefetch={false}`.
- Settings: no behaviour change, because only nav and onboarding links to `/settings` set `prefetch={false}`.
- What's new: no behaviour change, because `WhatsNewIndicator` and `Footer` links to `/whats-new` set `prefetch={false}`.
- Guest mode (localStorage): adds one device-local, non-PII hint key `poke-memory:boot-sprite-hint:v1` (registered in `lib/storage/keys.ts`, automatically swept by `clearLocalProgress`, excluded from `FunnelTracker` `PROGRESS_KEYS`).
- Cloud sync and database migrations (Cloudflare D1 / legacy Supabase projects): no change, because no database schema, RPC, sync leg, or `user_settings` field changes.
- Superuser mode and QA-seed scenarios: no change, because mastery flags, QA-seed hydration, and sync write-guard paths are untouched.
- Locales (`en`, `ja`, `zh-Hans`, `zh-Hant`, pseudo-locale): no change, because no message catalogue keys or translated strings change.
- Push notifications and the service worker (offline): no change to push notifications or SW cache strategy; SW continues to serve precached seed JSON and IDB-first WebP sprites cleanly without raw PNG fetches.
- Sign-in: no change to auth flows or account switching; `FirstVisitOnboardingModal` waits for `authLoading === false` before mounting.
- Privacy notice and sub-processors: no change; SSR HTML on `/` preserves PokéAPI attribution and UK company disclosure (`17258540`) inside the pre-mount hidden `<footer>`, and no new telemetry or sub-processor is added.
- Accessibility (keyboard, screen reader, reduced motion): no regressions; `FirstVisitOnboardingModal` keeps `inert`, `aria-hidden`, focus trap, and Escape handling once open, and `ReviewSession` skeleton keeps `aria-busy="true"`.
- README screenshots: no change, because rendered visuals and layouts are unchanged after load.
- Changelog fragments and the release: adds one `changed` fragment (`changelog.d/unreleased/2488-practice-100x-perf.md`) for a patch release.
- CI and GitHub Actions: no change to workflow definitions; all existing checks (`test`, `lint`, `coverage`, `perf-budget`, `openspec-required`, `changelog-gate`) apply.

## Out of scope

- Migrating off Next.js / Cloudflare Workers (Options B and C from `poke-memory-100x-audit.md`).
- Rewriting `buildSessionQueues` memoisation or introducing a five-card daily challenge.
- Changing FSRS scheduling maths, sync semantics, or offline pack contents.

## Owner decisions

- 26 December 2026: implement Option A (optimise in place on Cloudflare) from `poke-memory-100x-audit.md` targeting seed discovery, payload waterfall, sprite pop-in, and boot CLS while preserving gameplay, auth/guest flows, PokéAPI attribution, UK company disclosure (`17258540`), and Cloudflare build compatibility.

## Removes

- Eager mount-time `loadFlavorTexts()` fetch in `ReviewSession.tsx` (replaced by post-first-card idle deferral plus reveal-time warm-up).
- Speculative viewport RSC route prefetches on secondary shell/navigation/footer/modal `<Link>` elements.
- Unmatched raw-PNG decode fetches inside `decodeSpriteUrls` (replaced by DPR-matched pre-generated WebP URL resolution).

## Clarifications

- 26 December 2026: blind adversarial review requested adding the missing OpenSpec change, matching 2x/Retina DPR sprite decode widths to `next/image` `srcSet` (`150` -> `320` on `dpr > 1`), and rejecting future timestamps (`> now + 60_000`) in the inline `<head>` boot script with an execution test.
