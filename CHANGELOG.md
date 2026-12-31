# Changelog

All notable user-facing changes to poke-memory. Format loosely based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer 2.0.0](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

<!-- Add changelog entries to changelog.d/unreleased/ - see changelog.d/README.md -->

## [0.12.5] - 2026-12-31

### Added

- CI checks pull requests for new duplicate code and unused files, exports and dependencies.
- Practise dual types, ability exceptions and level 50 Speed in the Pokédex.

### Fixed

- Locked the mobile bottom navigation bar to the viewport bottom (`dvh`/`svh` shell, safe-area inset padding, synced content clearance, and AX5-safe tab sizing) so it never detaches on scroll, resize, or large text.
- Moved Practice nudges, error alerts, machine-translation banners, and toasts into shared non-squashing floating overlay stacks so pop-ups never shift or squash flashcards.
- Fixed mobile SE card clipping, AX5 horizontal overflows across all primary routes, sub-44 px touch targets, and internal jargon in customer-facing copy.

## [0.12.4] - 2026-12-29

### Changed

- Optimised Practice page loading on Cloudflare: preloaded core Pokémon seed data and returning-card sprites before hydration, deferred flavour-text and secondary route prefetches until idle, warmed WebP lookahead decoding, and eliminated initial layout shifts.
- Eliminated 60/120Hz swipe drag re-renders, per-grade IndexedDB re-parse storms, sequential cloud sync waterfalls, background Pasture animation loops, and layout shifts across Practice, Pokédex, Pasture, Stats, Journey, Settings, and the Service Worker.
- Made Practice, the Pokédex and every dialog easier to read and use: all grade buttons and type badges now meet WCAG AA contrast, Good is always green and Easy always blue, cards stay readable in the full mascot theme, pinch-to-zoom works again, the app uses its Geist typeface with proper Japanese and Chinese fonts, screen readers hear the right language, and animations respect Reduce Motion.

### Fixed

- Prevent aborted IndexedDB upgrade, read, and localStorage migration transactions from leaking unhandled `AbortError` promise rejections (#2498, #2496).
- Await readonly transaction completion (`tx.done`) in `idbReadKey` so a late transaction abort after `get` resolves still triggers key isolation in `idbGet` and retries in `idbTryGet` (#2500).

### Security

- Hardened browser security policies, account and sync requests, feedback limits and diagnostic privacy. Updated vulnerable dependencies.

## [0.12.3] - 2026-12-25

### Fixed

- Choosing which progress to keep at sign-in, or restoring from the cloud or a backup, no longer changes this device's active language or visit count.
- A restore that runs out of storage space now leaves everything as it was and tells you, instead of changing only your settings.
- Keeping or restoring your cloud progress brings back every learning language straight away.
- A backup file with two copies of the same card is refused.
- Show a clear notice when switching accounts on a browser fails because local storage could not be cleared.
- Update the privacy notice to mention that Web Push reminder subscriptions are also deleted when you sign out on that device.
- Signing out now stops review reminders on that browser. Turn them on again in Settings after signing back in.
- Switching accounts on a shared device no longer risks unsent reviews if the page closes partway.

## [0.12.2] - 2026-12-25

### Fixed

- An app update now waits for an offline download to finish instead of cutting it off.
- Changing timezone no longer counts the same review day twice towards a streak protection token.
- Earning a badge no longer undoes a streak protection change saved at the same moment.
- Practice shows your real streak on the morning a protection token saves it.
- Signing in with a different account on a shared device no longer brings over the previous person's cards.

## [0.12.1] - 2026-12-20

### Fixed

- Issue links in What’s New now open the correct GitHub repository (#2321).
- In the Pasture and biome view, the first tap now works after you hold a sprite and release outside it.

## [0.12.0] - 2026-11-20

### Added

- Choose any Pokémon as your favourite with the new Make favourite button on its Pokédex page, even before you have learned it, and heart others to build a shortlist. Your favourite now appears as your partner on Journey, in Share today and milestone images, beside the Pokémon of the day and, once mastered, in its own spot in Pasture.
- App colour themes now come from any Pokémon you have mastered, chosen with a search in Settings, with Match my favourite once your favourite is mastered.
- A Favourites group in the practice Scope control practises your hearted Pokémon.

### Changed

- "Optimise now" opens its own page, which fits your weights in the browser instead of on our server and shows its progress there.
- Poké Memory now runs on Cloudflare, and signed-in progress is stored in the EU. Optimising your review schedule now happens on your own device.
- Bug reports now reach the maintainer as an email instead of a Discord message, still with no account details. The privacy notice says these emails are deleted after 12 months.
- When a bug report is deleted, after 12 months or with your account, its notification in the maintainer's Discord channel is now deleted too, message preview included. The privacy notice is updated to match.

### Fixed

- The Almost mastered group in the practice Scope control no longer disappears when the page reloads or your settings sync.
- Daily reminders for an Almost mastered-only scope no longer count every due card.
- Daily reminders and streak nudges now reach people on time even when one push service is slow to answer.
- Reset all progress and Delete account now also clear grades waiting to sync from the browser's offline storage.
- Restoring a backup while signed in now only moves cards forward. Anything your account has got further with stays as it is, so this device and your account no longer disagree and later grades keep syncing.
- "Personalise my schedule" no longer fails with "not enough variety" for most review histories: the optimiser now learns from every review, not just the last one per card.

## [0.11.15] - 2026-10-23

### Changed

- Privacy notice: you can now complain to us first at privacy@pokememory.com, and we will acknowledge your complaint within 30 days, before going to the ICO.

### Security

- Server routes and Supabase clients can now use Supabase's new publishable and secret keys, ahead of the legacy keys being removed.

## [0.11.14] - 2026-09-30

### Changed

- Migrated `next/image` sprites from the deprecated `priority` prop to `preload` (Next 16), dropped redundant `priority={false}`, and banned `priority` on `<Image>` via ESLint.

### Fixed

- The streak-at-risk push now reads every candidate's streak history a page at a time, so at scale the last users' latest days are no longer truncated by the 1000-row API cap and no longer trigger a false nudge.

## [0.11.13] - 2026-09-29

### Fixed

- Signed-in grade history entries that failed to reach the cloud (offline, tab closed, or held for undo across a reload) are now re-sent on the next sync, so other devices and Stats no longer under-count them.

## [0.11.12] - 2026-09-29

### Fixed

- Undo now fully rolls back a signed-in grade: an undoable grade is held on the device and only sent to the cloud once it is committed (next grade, leaving the page, the tab hidden for 30 seconds or closed, or 5 minutes after grading), so an undone grade no longer reappears in your grade history or reverts your card after the next sync. Undo expires, without a message, when the grade is committed.
- Cloud pulls of card reviews and streak days now use a stable sort order across pages, so a concurrent write can no longer silently drop a card from a sync.
- The late-day streak nudge now decides whether you have already practised today from your streak days (your own local calendar day) instead of a UTC card date, so it reaches the users whose streak is genuinely at risk and no longer nudges those who have already kept it.

## [0.11.11] - 2026-09-29

### Changed

- Upgraded the error-monitoring SDK (Sentry) to v11 with all optional personal-data collection (user info, cookies, headers, request bodies, query strings) explicitly switched off and scrubbed from events.
- The privacy notice now names Sentry as the sub-processor for error monitoring and performance tracing (EU region, 90-day retention, no card data or user identifiers), and clarifies that guests send anonymous technical error reports even though their card progress never leaves the device.

## [0.11.10] - 2026-09-29

### Changed

- Removed the Sentry `webpack.treeshake.removeDebugLogging` build option, which did nothing because Next 16 builds with Turbopack, and corrected the `next.config.ts` notes that described the build as webpack-based. A new guard test (`lib/observability/nextConfigSentry.test.ts`) fails if a `webpack` Sentry option returns or the source-map upload hook is switched off. No behaviour change.

## [0.11.9] - 2026-07-25

### Added

- The Pokédex detail page shows an approximate "Mastered around <month year>" date, derived from your existing review history rather than a new stored field.
- Gym badges now show distinct 8-bit pixel-art medallion artwork instead of a plain star; locked badges show a greyed silhouette of their artwork.

### Security

- Pinned `@babel/core` to `^7.29.6` via npm `overrides` to clear Dependabot alert #13 (arbitrary file read via `sourceMappingURL` comment); it arrives transitively through `@sentry/nextjs`'s build-time bundler plugin and `eslint-config-next`, so it could not be bumped directly.

## [0.11.8] - 2026-07-16

### Added

- The end-of-session summary now previews how many new cards tomorrow will introduce alongside the reviews already due, so you can see the full shape of your next session at a glance.
- The Pokédex detail page now shows a "First reviewed" date for any species you have started, and a "Mastered" badge for species you currently have mastered, turning each entry into a small record of your learning journey.
- The all-done end-of-session screen now shows a "Pokémon of the day" spotlight: a daily-rotating species with its sprite and a fact, and a "reveal the name" prompt to flip it into view. The same Pokémon shows all day and rotates the next day.
- Signed-in users can now opt in to a late-day reminder that only fires when their streak is genuinely at risk (they have not practised today and no streak-protection token would save it automatically), never a duplicate of the primary daily reminder.

### Changed

- The Pokédex mastery filter now splits "Not yet mastered" into separate "New" and "Learning" pills, so you can browse only the species you have never seen or only the ones you are actively learning.

### Fixed

- Branching evolutions with identical triggers no longer show two forward cards with the same question but different answers: Cosmoem, Meowth and Wooper now name the game version or regional form in the prompt, and Wurmple (which evolves at random) carries a note that either result is correct.
- The Pokémon of the day spotlight now shows its sprite and heading straight away rather than waiting for its fact to load, so it no longer appears blank for a moment on a slow connection.
- Fixed a crash on browsers that block site data or cookies (seen on Windows), where the machine-translation notice and a few other storage reads could throw instead of degrading gracefully.

## [0.11.7] - 2026-07-15

### Added

- Verified typed entry now works for Japanese and Chinese learning languages: answers are graded against the native-script name, with romanised input (romaji / pinyin) accepted in the default lenient mode. A new answer-matching setting under Practice switches between lenient and native-script-only strict matching, and the reveal always shows both the native script and the romanisation.

### Changed

- The daily Web Push reminder route now reads through two SECURITY DEFINER RPCs (`get_push_targets`, `get_push_due_cards`, migration 046) instead of raw service-role table SELECTs, narrowing its cross-user read surface to the functions' explicit return contracts.
- Extracted four duplicated code patterns into single-source helpers (weekly code-quality digest #1906, items 2-5): the persisted-queue push + session-fallback engine shared by the sync retry and reconnect hooks (`lib/sync/pushWithFallback.ts`), the `getUser()` + 401 guard used by authenticated API routes (`lib/auth/requireAuth.ts`), the JSON-body parse guard used by POST API routes (`lib/api/parseJsonBody.ts`), and the inline section-heading Tailwind literal now routed through `sectionHeadingSm`. No behaviour change.

### Fixed

- Weekly workflow digest cron no longer dies at the agent turn cap: the 30-day signal gather (retro comments, review feedback, WIP commits, merged-PR bodies) is pre-fetched deterministically in a shell step and the agent reads prepared files.
- Journey milestone banner now reads as a crossed achievement ("Milestone reached: 100 Pokémon mastered!") instead of a bare number that looked like a wrong live count, and its banner and share text are localised in all four app locales.

## [0.11.6] - 2026-07-14

### Added

- E2E layout-regression check for the Higher-or-Lower minigame: bounding-box assertions on tile proportions and viewport-edge clearance (highlight-ring clipping), covering the two v0.11.5 visual regressions.

### Changed

- Extracted the bearer-token authorisation check duplicated across three API routes into a single shared helper (`lib/auth/bearerAuth.ts`); no behaviour change.

### Fixed

- Service-worker registration and update failures no longer surface as unhandled promise rejections. A browser that declines to register a service worker (private browsing, enterprise policy, a search-engine crawler) now degrades silently to an online-only page instead of reporting an error.
- The cron-health monitor now finds its own open tracking issues again: repeat failures update the existing issue in place instead of filing duplicates, and a recovered workflow's issue closes automatically on the next healthy run. The broken `gh issue list --search` marker lookup (the marker's colon parsed as a search qualifier and matched nothing) is replaced with the repo-standard local jq marker match.

## [0.11.5] - 2026-06-12

### Changed

- The Higher or Lower mini-game now launches from a "Play Higher or Lower" button on the end-of-session summary into the practice-card position, instead of being stacked at the bottom of the page. The summary collapses to a compact highlights bar while playing, and a "Back to summary" control returns to it.

### Fixed

- Play cry on reveal is now independent of the Cry cards setting: the toggle is no longer greyed out or labelled as disabled when cry cards are off.
- Cry audio served from the offline pack now plays on WebKit (Safari): the service worker honours range requests with a 206 response, fixing a silent stall that played no cry and added a delay when grading (#1886).
- The Higher or Lower tiles now render as content-sized cards (no longer stretched to the full height with empty space) and their highlight borders are no longer clipped at the screen edges.
- Settings toggles now save immediately when switched, so Play cry on reveal (and other toggles) no longer revert on navigation.

## [0.11.4] - 2026-06-11

### Changed

- Discord bug-report notifications now include a capped preview (up to 500 characters) of the feedback message, fetched route-side by id rather than via the pg_net trigger payload. The trigger payload and forbidden-fields guard are unchanged. Privacy notice, DPIA, and Children's Code assessment updated to record the Discord data flow.

### Fixed

- Fix Higher-or-Lower Next/Play-again button pushed below the fold on mobile: adopt the flex-1 min-h-0 shrinkable sprite row plus flex-none pinned footer layout so the action button is always visible without scrolling, and remove the scrollIntoView workaround from #1447.
- Offline pack download now checks available storage headroom (via `navigator.storage.estimate()`) before starting, comparing it against the pack's expected size plus a buffer for concurrent progress saves. When space is tight a low-storage warning appears with "Cancel" and "Download anyway" options, instead of silently filling the origin quota and disrupting card-progress saves. If the Storage API is unavailable the download proceeds as before.
- Lifted the "Send feedback" entry to the top of Settings (above all accordions) so it is reachable without scrolling (#1849). The buried bottom link has been removed.
- Added feedback/bug/report/contact/support synonyms to the Settings search index so searching "feedback", "bug", or "report" surfaces the entry (#1849).
- Added an optional "Which page is this about?" selector to the feedback form; the stored page now reflects the user-stated route (or null), so the Discord bug notification no longer shows a constant "Page: /settings" (#1847).
- Account switch now clears the previous user's IndexedDB review session and grade log, so their progress can no longer blend into the next signed-in account on a shared device.
- Mastery badges can now be earned in every learning language: badge checks, the Stats mastery and struggling panels, the per-game breakdown, the Journey timeline and close-to-mastery list, and the favourite-theme unlock all follow your active Pokémon-name language instead of silently evaluating English-only progress.
- The "I already know these" onboarding quiz no longer double-grades species when more than one learning language is enrolled, and its grades now sync with the correct language.
- Journey evolution wall now shows Pokémon names in your chosen Pokémon-name language (Japanese, Simplified Chinese, Traditional Chinese) instead of always showing English names. Image alt text and edge aria-labels are updated to match.
- Stats "Struggling cards" list now resolves locale names via the locale-aware hook; the speciesId field was missing from StrugglingCard, preventing the hook from being called at all.
- Higher-or-Lower minigame tiles now display localised Pokémon names instead of raw English seed names.
- Pokédex and Pasture search now matches the locale name and transliteration (rōmaji for Japanese, pinyin for Chinese) as well as the English name, so searching by the name visible on screen works for all supported locales.
- Pokédex alphabetical sort now uses the displayed locale name with an appropriate collator instead of sorting by invisible English strings.
- Streak days and grade-log entries are now recorded in your timezone, so evening reviews no longer land on the wrong day, phantom gaps no longer break streaks or auto-spend protection tokens, and the Stats charts count today's reviews immediately.
- Date displays no longer shift one day late for UTC+13/+14 timezones, the due-forecast axis labels now match their tooltips everywhere west of UTC, and the Stats history windows no longer skip a date across DST changes.
- Closed six superuser write-guard gaps: sign-in callback no longer uploads QA-seeded cards; Pasture mark-seen respects the guard; Settings regional-prefs pushes are suppressed while any flag is on; a persisted cleanup-pending marker keeps writes suppressed throughout `exitCleanup` so a degraded pull cannot allow seeded data to reach Supabase; the guest destructive reset now clears all seeded state (streak, protection tokens, grade log, mastered-count cache) via `clearSeedScenario`; the QA-seed active indicator now survives a cancelled or failed cleanup; and the Cmd/Ctrl+Z undo handler captures the current guard value rather than a stale closure.
- GDPR data export now paginates the grade_log fetch, ensuring users with more than 1000 reviews receive a complete export (previously silently truncated at the PostgREST 1000-row cap).
- `pullGradeLog` and `pullStreak` paginate to completion so a fresh device always receives the full review history and streak history rather than only the oldest 1000 rows.
- The daily push notification route paginates the due-card query and adds an ORDER BY for deterministic offset pagination, preventing large backlogs from being miscounted or skipped.
- The FSRS optimiser fetches the full grade log rather than only the oldest 1000 rows, so personalised weights reflect the user's complete review history.
- A shared `fetchAllPages` helper (`lib/sync/paginatedFetch.ts`) provides a tested, client-agnostic pagination loop so future queries do not silently re-introduce the cap.
- Offline grades from a force-killed tab are no longer silently discarded: the persisted queue is rehydrated on the next session and pushed to the cloud.
- A card rejected by the regression trigger (SQLSTATE 23514) is now evicted from the retry queue instead of being retried forever and poisoning the unload beacon batch.
- `updated_at` on `card_reviews` is now stamped server-side by a `BEFORE UPDATE` trigger (migration 043) so the `lastPullAt` clock-skew anchor is always authoritative regardless of the pushing device's clock.
- `pullAndMerge` and the `useSyncOnUnload` catch path re-read the current sync status immediately before writing, preventing concurrent legs from clobbering each other's fields.
- Re-grading the same card while a push is in flight no longer causes the newer re-grade to be silently dropped from the queue.
- `clearLocalProgress` no longer sweeps other users' archived state on a shared device.
- Seed pipeline: `flattenChain` now picks the region-tagged evolution detail (fixing silent omission of Alolan, Galarian, Hisuian, and Paldean form-aware evolution edges); `buildVarietiesLookup` keys by regional prefix so multi-segment slugs (e.g. "galar-standard") resolve correctly.
- Seed pipeline: a failed evolution-chain fetch now exits the seed run immediately rather than persisting an empty chain; `validateShards` asserts at least one form-aware edge (id > 10000) and, when prior chain data is supplied, that no previously non-empty chain has become empty.
- Seed pipeline: 429 rate-limit responses are now retried with backoff (previously immediately fatal, causing silent species drops); `validateSpeciesIds` checks set membership so a dropped species is detected even when new species arrive in the same run.
- Seed pipeline: `writeSplitSeedFiles` now writes `generated-core.json` and `generated-chains.json` to `public/pokemon-data/` as well as `lib/pokemon/` (mirroring the existing flavor/locale-names dual-write); `validateShardParity` asserts byte-equality of all four shards between both directories.
- Seed validator: flavour-shard check now only requires records with non-empty `flavorTexts` in `generated.json` to appear in the shard, preventing a false-positive failure on freshly-backfilled flavourless species.
- Service worker no longer caches authenticated `/api/**` responses: the GDPR export CSV can no longer persist in Cache Storage after sign-out or be served to a different account.
- SKIP_WAITING multi-tab gate now uses `REQUEST_SKIP_WAITING` so Serwist's unconditional built-in listener cannot bypass it, and queries `includeUncontrolled:true` so the client count is accurate for a waiting worker.
- Push toggle now reconciles against the server on mount: an orphaned subscription (server row deleted after a 410) is re-inserted automatically or the toggle is flipped off so the user knows reminders have stopped.
- F7: cry auto-play effect now fires only when the displayed card's id changes, not on every grade that updates the cards array
- F10: typed-entry normaliser folds U+2018/U+2019 typographic apostrophes to ASCII and strips ♀/♂, so Farfetch'd, Sirfetch'd, Nidoran♀ and Nidoran♂ can now be graded Good
- F19: forgetting-horizon projection now anchors on lastReview instead of dueDate, fixing the double-interval overestimate
- F28+F32: /api/feedback now rate-limits via check_rate_limit RPC and caps page/appVersion fields to 300 chars
- F29: /api/srs/optimize pre-stamps an in-progress marker before the CPU-heavy fit, closing the concurrent-request window (migration-free)
- F36: TTS speakName now threads the active pokemonNameLocale into the utterance lang and voice selection, and skips English MP3s for non-English locales
- F40: MasteryOverTimeChart tooltip now formats dates via the user's date format preference; formatXTick helper hoisted to formatChartDate in lib/utils/format-date.ts (shared with ActivityHistoryChart)
- F41: five inlined Tailwind literals replaced with class-name constants (mutedTextXs, mutedText, pageTitle)
- F44: saveSettings now falls back to pokemonNameLocale when activePokemonNameLocale is absent, preserving locale enrolment from pre-#1484 backups
- F48: future-direction forgotten pill now counts relative to the projectable population (trackedCount) rather than totalSpecies (~1025)
- F53: robots.txt Disallow rule for /audit-themes no longer has a trailing slash, correctly matching the route
- F59: pretendAllMastered past overlay now synthesises events before the earliest checkpoint so all past snapshots show the full mastered count
- Theme unlock and the applied-favourite check now use the same species-level mastery rule as the Pasture and Stats (both the name and reverse legs, mastered in any enrolled locale), instead of unlocking on the name card alone. Already-applied favourites are grandfathered and kept.
- Feedback submission no longer fails with 429/500 for all users: added 'feedback' action to check_rate_limit (migration 045) and made the route fail-open on RPC errors rather than treating them as rate-limit blocks (#1883)

### Security

- Drop the dead `usernames_select_public` RLS policy; all username rows are no longer publicly readable via PostgREST now that the sign-up/sign-in path runs entirely through Server Actions.

## [0.11.3] - 2026-06-10

### Added

- The maintainer receives Discord notifications when users submit feedback: immediate ping for bug reports, weekly digest for all categories.
- Added Sentry error and performance monitoring (`@sentry/nextjs`): client, Node, and Edge runtime initialisation, server-side `onRequestError` hook, and client error-boundary capture. Wired inert until the maintainer provisions the DSN and auth token.
- Settings > About now shows the active service-worker version alongside the app version, with a clear warning when they differ (indicating a pending update). (#1826)
- Settings "Last synced" time now correctly honours the user's configured timezone, matching the fix previously applied to Stats. (#1823)
- Added `app/global-error.tsx`: a root-layout error boundary that reports uncaught errors to Sentry. `app/error.tsx` does not catch errors thrown in the root layout or template; this boundary fills that gap (follow-up #1822).

### Changed

- Offline download progress now shows MB-scale bytes (e.g. "60.0 MB downloaded") rather than coarse GB-with-one-decimal ("0.1 GB"), making progress meaningful from the start of the run.
- Added a "Delete offline cache" button to the Offline settings section so users can reclaim the storage used by the downloaded sprite and cry pack without clearing all site data.

### Fixed

- Fixed the Practice-page bottom tab bar floating ~21px above the bottom of the screen on iOS (it now sits flush). The bottom nav is an in-flow app-shell child anchored to the large viewport (`lvh`) instead of `position:fixed`, so it reaches the true visible bottom on non-scrolling pages.
- On desktop (md+) the layout reverts to normal document scroll so existing scrollable pages are unaffected.
- Fixed the ~6-second blank (black) screen on PWA cold launch. The cause was the Practice cold-boot session build calling `new Intl.DateTimeFormat(...)` once per card (via the SRS scheduler's date helpers), thousands of constructions that blocked the main thread before first paint. The per-timezone formatter is now cached, collapsing the per-card date cost from ~147ms to ~4ms per session-build pass over the full deck and removing the main-thread block.
- Offline sprite/cry pack now stored in IndexedDB instead of Cache Storage, eliminating the root cause of the iOS PWA cold-launch hang (#1803). A Cache Storage with ~10,000+ entries makes WebKit's `cache.match` globally slow, stalling render-critical precache lookups on every cold launch. Moving the offline pack to IndexedDB keeps Cache Storage small so cold launch is fast regardless of whether the pack is downloaded.
- On SW activate, the old `poke-memory-sprites-v2` / `poke-memory-cries-v2` Cache Storage buckets are deleted automatically, unblocking existing affected users without any manual action.
- The "Delete offline cache" button now clears the IndexedDB offline-pack store and also sweeps the legacy Cache Storage buckets for users who have not yet received the new SW activate.
- Fixed the remaining PWA cold-launch hang by switching the service-worker navigation strategy from `NetworkFirst` (10 s timeout) to `StaleWhileRevalidate`. The SW now serves the cached app shell instantly on cold launch rather than blocking paint until the network returns the HTML document.
- Precached the Pokémon seed data (`public/pokemon-data/*.json`) so cards render immediately on cold launch without a separate network round-trip.
- Fix scroll regression on Settings, /privacy and /terms: the #1801/#1839 app-shell change made `[data-scroll-region]` always `overflow-hidden`, leaving pages that do not use PageShell unable to scroll on mobile.
- Extract `ScrollRegion` client component that reads `usePathname()` and applies `overflow-hidden` only on the Practice route (`/`), `overflow-y-auto` on every other route, and `md:overflow-visible` on desktop.
- Revert PageShell's internal `overflow-y-auto min-h-0` so there is a single scroller per page and no nested double-scroll on PageShell pages (#1801, #1839).
- Practice: all card variants now shrink to fit the viewport with no scroll and no clipping on any supported device (iPhone SE to iPhone 17 Pro). The SpritePicker 2x2 grid fills the flex-1 card region and scales sprites via `max-h-full / w-auto / object-contain`, so it no longer overflows or clips the queue-state badge on short viewports. The reverse-card variant no longer uses `overflow-y-auto` on the card region. Name, evolution, reverse-evolution, multiple-choice, and typed-entry card sprites use `max-h` instead of fixed `h-` so they can shrink on very short viewports. Builds on #1801 and #1839.
- Fixed Practice content being clipped and scrollable on mobile after the #1801 app-shell change. Scroll ownership is now per-page: the app-shell fit region is `overflow-hidden` (no scroll, Practice fits); pages that need to scroll (Pokédex, Pasture, Stats, etc.) own their own `overflow-y-auto` inside the PageShell `<main>` element.
- Fixed the pick-the-sprite practice card clipping its top pill and bottom controls on mobile: the 2x2 sprite grid now shrinks to fit the available height so nothing is cut off (follow-up to the bottom-bar app-shell fix).

## [0.11.2] - 2026-06-08

### Changed

- Corrected mastery descriptions in the Pasture reps info panel and the Trainer Card level tooltip to reflect the stability-based mastery rule introduced in #1765, removing references to the old reps >= 3 gate.
- Removed the deprecated "Mastery threshold" setting control from Settings (the setting no longer affected mastery since #1765).

### Removed

- Removed always-redundant per-direction (name/reverse) mastery rows and blocked hint from the Pasture long-press popover. The Pasture only ever shows fully-mastered species, so both legs were invariably "Mastered". The rows remain on the Pokédex detail panel and Journey where they are meaningful.

### Fixed

- Pokédex grid sprites now render crisply on retina screens (2x/3x DPR). A `srcset` with 1x=64 px, 2x=120 px, and 3x=192 px WebP variants lets the browser pick the sharpest source for the device. The 120 and 192 px files were already in the offline precache, so no extra bytes are added for offline users.
- The offline-download progress now counts real downloaded bytes instead of a flat per-file estimate, storage usage is shown in GB, and the storage figure refreshes while the download runs.
- Offline precache now downloads only the 9 WebP widths used by offline-reachable surfaces (drops the 180 px `ThemeWatermark` decorative variant), cutting the precache from ~67.5 MB to ~59.7 MB of actual file bytes.
- "Last synced" time on the Stats page now respects the user's configured timezone instead of the browser's local timezone.
- Completing a scoped practice group no longer silently drops the filter on navigation. The active scope is now shown on the end-of-session screen, and a "Clear filter to keep practising" button makes resuming the full card set a deliberate action.

### Security

- Add per-IP rate-limit throttle on username sign-up and sign-in Server Actions (migration 041): salted-hash IP bucketing via `public.check_rate_limit` SECURITY DEFINER RPC, 5 sign-up/10 min + 10 sign-in/10 min caps, raw IP never persisted; `rate_limited` error surfaced in all four locales.
- DB security audit: add explicit deny-all SELECT policy on `feedback` to document service-role-only intent; revoke `authenticated` execute on `reconcile_grade_log_orphans` maintenance RPC; document `delete_account`/`reset_all_progress` as intended SECURITY DEFINER; note `pg_net`-in-public WONTFIX.

## [0.11.1] - 2026-06-07

### Added

- Pasture, the Pokédex detail panel and the Journey "Close to mastery" list now show per-direction mastery status (name card vs reverse card), with a hint naming the leg that is blocking full mastery.
- New "Almost mastered" practice preset scopes a session to species where one direction is mastered but the other is not yet, so you can close the gap directly.

### Changed

- Offline precache reduced from ~212 MB to ~67.5 MB (drops ~144.6 MB, 68%) by switching the Pokédex grid to the pre-generated 64 px WebP sprites already in the precache, and removing raw PNGs from the precache list. Offline Pokédex browsing is unchanged.
- Biome detail page heading hierarchy audited and confirmed correct: one `<h1>` for the biome name, no skipped levels. Added component tests asserting the heading outline (#1758).
- Mastery now uses FSRS stability (>= 21 days) instead of the old `reps >= 3` sub-gate. Cards that had reached a large interval via an early Easy grade but were stuck waiting for a third review now correctly count as mastered. A lapse that drops stability below 21 reverts a species to learning; earned gym badges are unaffected.

## [0.11.0] - 2026-06-07

### Changed

- Privacy notice (§1) now states the ICO registration number (ZC165261) for Frazzled Productions Ltd, confirming the data protection fee has been paid.

### Removed

- Removed the Pokéball loading overlay (`#pwa-splash`) that appeared during PWA boot. Boot-perf work (#1677/#1705) resolved the blank-content gap it was covering, and the literal Pokéball SVG was gratuitous Pokémon branding. The neutral theme background now shows through during hydration. The iOS cold-launch fix (apple-touch-startup-image PNGs) is unaffected.

### Fixed

- Fixed multi-user data isolation: switching accounts on one device no longer blends one user's cards, streak, grade log, or settings into another's session, and no longer pushes the blended state to the incoming user's cloud account. Outgoing user's local data is preserved in a per-user archive so it is restored if they sign back in.
- Fixed the iOS bottom tab bar detaching from the screen bottom on cold load and snapping into place after the first scroll. Changed `min-h-dvh` to `min-h-[100svh]` on `<body>`: `svh` (URL-bar-expanded height) is correct at first paint, whereas `dvh` (URL-bar-collapsed height) resolved to the wrong value before any scroll reconciled the viewports (#1728).
- Fixed production `/sw/sw.js` returning HTTP 500 (file-trace gap under `cacheComponents: true`); PWA updates are now restored for all installed users.
- PWA now discovers and adopts fresh builds faster: the hidden-tab update check fires after 90 s (down from 5 min) and the background interval runs every hour (down from 4 h).
- The PWA service worker is now served as a true static asset (`public/sw/sw.js`) generated at build time, rather than by a request-time serverless function. This removes the class of bug behind the earlier production 500 (#1749) for good, instead of patching it: a Next.js upgrade can no longer reintroduce a missing-module failure, and the worker is served straight from the CDN. The registration URL is unchanged, so installed PWAs keep working without re-registering.

## [0.10.35] - 2026-06-06

### Added

- Pasture now shows a one-shot hint on first visit ("Press and hold any Pokémon to see its name, mastery date, and review interval") so the long-press detail popover is discoverable. The hint is dismissed with a single tap and never re-appears.
- Practice screen now shows a one-shot hint ("Finish your session for a bonus mini-game") once you have seen at least one Pokémon in a session, signposting the Higher or Lower stat challenge that unlocks after two Pokémon. The hint is dismissed with a single tap and never re-appears.
- Added accessible info affordances for "Closest to mastery" sort and queue-state badges: a small circle-i `InfoButton` explains FSRS jargon in plain language, keyboard-reachable and localised across all four supported locales.
- Stats page: new "Languages" card for multi-language learners, showing each enrolled locale's card count, mastery percentage, and last review date. Hidden for single-locale users.
- Journey page now shows a "Languages" section for users studying multiple Pokémon name locales, with per-language mastery count and best review day. Visible only when the Languages lab flag is on and more than one language is enrolled.
- Added "Send feedback" entry point in Settings (Account &amp; Data section) that opens a modal for reporting bugs, requesting features, or leaving general feedback. Works for both guests and signed-in users. The form captures the current page path and app version automatically and includes a privacy notice reminding users not to share personal information.
- Added an accessible info affordance for the reps badge on the Pasture "Next arrivals" strip: a circle-i `InfoButton` in the section heading explains what reps means in plain language ("how many times you have reviewed this card so far"), keyboard-reachable and localised across all four supported locales.
- Guest sign-up nudge on Stats and Journey pages: a one-shot loss-aversion callout appears for guests who have mastered 10 or more Pokémon, or completed 3 or more practice sessions, prompting them to create a free account before browser data is cleared.
- Replace the `SignInPicker` dropdown with a `SignInSheet` bottom sheet / centred modal that leads with a value-prop heading and a full a11y contract (focus trap, inert backdrop, Escape to close, focus restore). The sheet is the single sign-in surface: the `GuestSignUpNudge` CTA now opens it instead of its own inline provider picker.
- Added username/password sign-in as a secondary door in the SignInSheet. Accounts use a synthetic email internally; the username is the only identifier shown to the user. Sign-up includes prominent no-password-reset and no-real-name warnings in all four locales.
- Added a low-key "More from Frazzled Productions" cross-promo link to frazzledproductions.com, in the footer and under Settings → About (so mobile bottom-nav users, who do not see the footer, still get it). Opens in a new tab. Copy added in all four locales.
- Add QA cloud seeder script (`npm run qa:seed-cloud`) that creates five durable named users in the QA Supabase project (`qa-fresh`, `qa-mastery`, `qa-locale`, `qa-streak`, `qa-conflict`) and seeds each with a faithful, cloud-specific dataset via the service-role client. Includes `--dry-run` mode (no network calls or credentials required) and a forcing-function test suite that enforces FSRS bounds, name+reverse pairing, and locale consistency.

### Changed

- Privacy notice, Terms of Use, and DPIA updated to identify the data controller and service operator as Frazzled Productions Ltd (company number 17258540), registered in England and Wales.
- Statutory trading disclosure (registered name, company number, and registered office) added to the site footer (desktop/hamburger-nav) and the Settings About section (bottom-nav mobile), so it is reachable from every page. Rendered from a single shared source component (`CompanyDisclosure`).
- Internal: extracted shared `DismissableBanner` component from near-duplicate `GradeErrorBanner` and `StorageQuotaBanner` alert banners; no visual change.
- Move all hardcoded English `aria-label` strings across 15 component and page files into the next-intl message catalogues. Dynamic labels use ICU parameters. All four locale catalogues (en, ja, zh-Hans, zh-Hant) updated; xx-pseudo regenerated.
- Privacy notice and DPIA updated to cover the new feedback-submission data flow (lawful basis, retention period, cascade deletion on account delete, and child-friendly summary item).
- Analytics: emit an `app_open` custom event on load with bucketed, non-PII properties (`userType` and `progressBucket`) to measure the guest-to-account funnel. Privacy notice updated to disclose the event.
- Updated the privacy notice, Terms of Use, DPIA, and Children's Code assessment for the new username/password sign-in door (#1671): the OAuth-only framing is gone, the chosen username is documented as the personal data collected, the DPIA R4 child-account risk is re-assessed (the inherited 13+ age gate no longer applies to this door, mitigated by the uniform Children's Code standards), and the Terms warn that username/password accounts have no password-reset path. Email-related compliance copy (SMTP sub-processor, auth-email lawful basis) is deferred until magic-link sign-in ships, since no email is collected today.
- Add async seed-loading infrastructure: `seed-constants.ts` (extracted ID-namespace constants), `buildSeed` pure function in `seed.ts`, `seed-async.ts` module-singleton loader that fetches `generated-core.json` + `generated-chains.json` from `public/pokemon-data/` at runtime, and `SeedContext.tsx` React context. Existing synchronous `SEED_POKEMON` / `SEED_EVOLUTION_CARDS` / `SEED_REVERSE_EVOLUTION_CARDS` exports are unchanged. Stage 1 of #1677.
- Remove the ~1.28 MB Pokémon seed JSON from the first-load client bundles of all non-Practice routes (Pokédex, Stats, Settings, Pasture, Journey, Auth callback). The seed now loads asynchronously via `SeedContext`; pages gate their effects on `seed !== null` and render normally once data arrives. The QA-seed scenario builders and backup import/export read the loaded seed instead of value-importing it, and a `check:bundle` CI guard fails the build if the seed ever leaks back into a static chunk.

### Fixed

- Hotfix PRs merged directly to `main` now automatically backmerge into `qa` so the next promotion PR is never silently behind. Previously a hotfix could block auto-merge until a manual sync PR was raised.
- Removed the hard horizontal divider line that appeared under the ProfileStatusBar on all non-Practice pages (Pokédex, Pasture, Stats, Journey). The non-theme zinc border read as a near-black line in dark mode; the Nav's own border already delimits the header region.
- Pasture: resolve Pokémon names via `useLocalePokemonName` for the sprite button `aria-label`, `<Image alt>`, popover `aria-label`, and popover visible name. Screen-reader users in Japanese, Simplified Chinese, and Traditional Chinese now hear the locale-appropriate name rather than the English name. Popover visible name is wrapped in `<span lang>` for non-English locales.
- The Pasture biome "Latest addition" name now renders in the active Pokémon name locale (ja / zh-Hans / zh-Hant) instead of always in English, on both the main Pasture screen and the per-biome detail page. The name is wrapped in a `lang` attribute for correct screen-reader pronunciation.
- Release cut (`auto-release.yml`) no longer fails on changelog fragments that carry an extra `issue:` front-matter key. The cut and the PR-time lint now share one parser (`scripts/lib/changelog-fragment.mjs`), so they can never disagree on what a valid fragment is.
- Added a daily `qa-drift-check` job that detects when `qa` was left un-reset after a release (main no longer an ancestor of qa) and opens a tracking issue, instead of the drift surfacing as merge conflicts at the next promotion.
- Added iOS PWA splash screens for four common iPhone form-factors that previously cold-launched to a black screen (390×844, 428×926, 414×896 @2× and @3×, covering iPhone 12/13/14, the Pro Max line, XR/11, and XS Max/11 Pro Max). The device table is now a single source of truth (`lib/pwa/splashDevices.ts`) shared by the PNG generator and the layout metadata, with a CI guard asserting every device has correctly-sized PNGs and a matching media query.
- Stage 2 of async seed loading (#1677 / #1604): `ReviewSession` now reads the seed from `useSeed()` (SeedContext) instead of a direct module-level import of `@/lib/pokemon/seed`. `SEED_POKEMON` and `SEED_EVOLUTION_CARDS` are no longer value-imported by the practice page at module level, so the seed JSON is not required to parse synchronously before the ReviewSession component can render. A branded loading skeleton and a retry-on-error state replace the previous synchronous block.
- `<SeedProvider>` wired into `app/layout.tsx`, making the async seed available to all routes via `useSeed()`.
- The `EvolutionCard` type alias conflict (component vs data type) in `ReviewSession.tsx` resolved by aliasing the data type as `SeedEvolutionCard`.
- Missing `</SeedProvider>` closing tag in `app/layout.tsx` fixed.
- `ReviewSession.test.tsx` updated: `vi.mock("@/lib/pokemon/SeedContext")` added, providing a stable `useSeed()` mock that returns seed data via the existing `mockSeedPokemon` fixture. All 103 existing tests continue to pass.
- Boot-path (practice route `/`) consumer migration complete: `lib/review/scope.ts`, `lib/superuser/SuperuserContext.tsx`, and `lib/profile/useProfileStatus.ts` no longer value-import from `@/lib/pokemon/seed` at module level. `scope.ts` uses `getSeedIfLoaded()` with correct lazy-only memoisation (never caches an empty result); `SuperuserContext.tsx` calls `await loadSeed()` inside the async exit-cleanup effect; `useProfileStatus.ts` reads `seed?.seedPokemon.length` from `useSeed()` and re-runs when the seed loads. The settings route (which includes `KnownPokemonQuiz`) still statically imports seed data and will be decoupled in Stage 3.
- `vitest.setup.node.ts` and `vitest.setup.ts` updated to call `_primeSeed()` with the full seed, so `getSeedIfLoaded()` returns real data in all test environments without triggering a fetch.
- `GameScopePicker.test.tsx` updated to mock `@/lib/pokemon/SeedContext` (the component was migrated to `useSeed()` in Stage 2) so its 10 unit tests continue to pass.
- Bundle verification: after the build, the 1.28 MB seed chunk (`0fw0.e~tljz7m.js`) is NOT referenced in `index.html` (the `/` route's first-load HTML). The seed JSON has left the boot path. `Ivysaur`, `captureRate`, and other seed-unique identifiers are absent from all 20 first-load chunks (~1.25 MB total, dominated by the React/Next.js/Supabase framework chunks).
- Corrected the Higher or Lower hint copy so it accurately says the mini-game appears after you finish today's cards (with the at-least-two-Pokémon caveat), rather than implying it unlocks after reviewing two Pokémon. Updated in all four locales.
- Sync: stop stale clients from clobbering `user_settings` sub-objects (streakProtection, onboarding, earnedBadges). The LWW pull branch now snapshots the applied settings so the next push sees a zero diff; first-push default-pruning prevents a fresh device from overwriting richer cloud values with defaults.
- Integration tests no longer false-fail when run in a non-UTC timezone. Postgres `date` columns are now read back via local date components (a shared `pgDateToISO` helper) instead of `toISOString().slice(0, 10)`, which shifted the day in timezones behind UTC. Affects `pull-and-merge` and `reconcile-orphans`.
- The Higher or Lower teaser no longer appears after the first card. It now shows only once at least two Pokémon have been seen, matching the mini-game's own minimum (the game renders at the end of the session and needs two Pokémon), so it never teases a game the user cannot reach.

## [0.10.34] - 2026-06-03

### Fixed

- PWA cold-start on iOS no longer shows a black screen while JavaScript loads. The correct background colour is now applied immediately, and a Pokéball loading indicator appears after 300 ms so the app looks responsive rather than broken.

## [0.10.33] - 2026-06-02

### Added

- Practice screen now surfaces a dismissible nudge pointing to Settings > Offline when repeated slow sprite loads (3+) or five practice sessions without a download are detected, so users who experience slowness can discover the 166 MB pre-fetch feature without hunting through Settings.
- Offline Settings section now shows whether downloaded content is "Up to date" or "Update available (N new)" by comparing a content manifest signature stored at download time against the current asset set. The Update button is disabled when content is already current, removing the blind-click guesswork.
- Status bar pills (streak, protection tokens, mastery) now reveal their meaning on tap (touch) or hover/focus (desktop), so sighted users do not have to guess what the icons represent.

### Changed

- Daily push notifications now cover all your learning languages, not just the active one. If you are learning multiple languages, the notification body shows a per-language due count (e.g. "English 12, 日本語 8") alongside the global total.
- The child-facing privacy summary on the Privacy page now renders in your chosen app language (Japanese, Simplified Chinese, Traditional Chinese, and English), instead of always showing in English.
- Pokédex entry rows in the species detail panel now show the source game name(s) instead of the repeated "Pokédex entry" label (e.g. "Red · Blue", "FireRed · LeafGreen · Emerald +2"). When the same text appears in multiple games, the row is shown once with all its games listed.

### Fixed

- Fixed a crash in the Stats "Accuracy by card direction" chart where Recharts passing an empty payload array during chart transitions caused a `TypeError`.

## [0.10.32] - 2026-06-02

### Added

- Added a persistent profile status bar showing your streak, protection-token balance, and mastery progress at a glance on every page, including the Practice screen on mobile. The three signals render as consistent icon pills drawn from one shared source, and the streak and token pips that previously sat separately on the Practice and Stats screens are now carried by the bar.
- Each language you are learning now has its own independent practice progress and daily new-card budget. Switching the Pokémon-name language from the status-bar pill draws that language's own queue, so studying Japanese names no longer touches your English progress (your streak and protection tokens stay shared across all languages). Typed-entry answering stays English-only for now and falls back to tap-to-reveal in other languages.
- Enrolled learning languages now sync across devices and survive signing in on a new device: the union of all enrolled languages (and the tombstone of removed ones) is merged on every background pull, so adding Japanese on your phone is visible on your tablet after the next sync.

## [0.10.31] - 2026-06-01

### Changed

- Contact addresses updated to Frazzled Productions Google Workspace addresses: `privacy@pokememory.com` (legal/GDPR contact in the privacy notice, terms, and DPIA) and `hello@pokememory.com` (translation-feedback string, in-app and all locales).

## [0.10.30] - 2026-06-01

### Changed

- Improved Japanese and Chinese (Simplified and Traditional) onboarding copy: replaced technical jargon and machine-translated register with child-appropriate, natural-language phrasing across the first-visit modal. An in-app "machine-translated" banner and "preview" locale label remain in place until full native-speaker sign-off is completed.
- Added an inline note in Settings (Audio section) and the first-visit onboarding modal that spoken Pokémon names use AI-generated audio still being improved, so some may be mispronounced. Removed the stale "Voice sounding robotic?" hint, which addressed a device-TTS fallback that is rarely heard now that pre-generated name audio is fully covered.

### Fixed

- Fixed a crash where grading a card with an invalid FSRS state (stability 0 written by an older app version) threw `FSRSValidationError` and permanently bricked the Practice screen. Invalid states are now healed to a clean initial state on load, and the error boundary offers a "Reset local practice data" escape hatch as a last resort.
- Stats "Last synced" and sync-error time stamps now render in 24-hour format (e.g. `20:03`) rather than 12-hour (e.g. `08:03PM`), consistent with the app's British-English convention.

## [0.10.29] - 2026-06-01

### Changed

- Streak protection token toast now matches the app's design language: uses the shared card panel, neutral icon background, and standard typography tokens instead of bespoke blue accent colours.

### Fixed

- Push notification due-count now reflects only the cards in the user's active Pokémon name locale, preventing inflated counts for users who have practised in multiple locales.
- Alternate-form Pokémon (Alolan, Galarian, Mega variants) no longer appear in the "Mark Pokémon I already know" quiz when alternate forms are disabled (the default). Previously, tapping those cards created FSRS states for cards that would never surface in practice.
- The practice scope nudge now only appears after 3 completed sessions, and is suppressed permanently if the scope control was already used or a non-empty scope is already saved.
- Settings: opening the "Mark Pokémon I already know" quiz now scrolls the heading and intro to the top of the screen instead of centring them (which hid the heading above the fold and left the user mid-list).
- Fixed push notification over-reporting new cards when both forward-evolution and reverse-evolution are enabled. The notification now correctly shows the shared evolution bucket total rather than counting it twice.

## [0.10.28] - 2026-06-01

### Added

- Streak protection token events are now surfaced as just-in-time toasts at the moment a token is earned or spent, so you always know when your streak is being protected.
- Token balance and a "days to your next milestone" countdown now sit alongside your streak on the Practice screen and the Stats page, so streak status shows up where you act on it. Token balance appears only when you hold at least one token (not colour-only); the milestone countdown shows when you have an active streak.
- Locked Pokédex detail sections (Base Stats, Facts, Evolution Chain) now show an "Unlocks when you master this Pokémon" placeholder rather than appearing empty.
- The theme/mascot picker on Settings shows a "Master your first Pokémon to unlock themes" prompt with a link to Practice instead of rendering nothing.
- Pasture's empty state now explains its purpose as your mastered-Pokémon collection.
- Journey page now shows a dismissible "What the rings mean" explainer near the mastery rings, explaining Locked, Learning, Mastered, and Introduced. The hint is a one-shot hint with its own flag, so existing users see it on their next visit.
- Settings Practice tab now shows a dismissible nudge above the Quickstart quiz, pointing users at "Mark Pokémon I already know" to fast-track species they already recognise.
- Practice screen now shows a one-shot dismissible nudge pointing at the Scope control below it, surfacing generation, type, and group filters to users who have completed first-visit onboarding. Both nudges use dedicated flags so they appear for existing users and reset with "Show onboarding again".

## [0.10.27] - 2026-05-31

### Changed

- Simplified onboarding copy to plain-English reading age: removed jargon ("spaced repetition", "scheduler", "surfaces each card") from the intro, grading note, and guest storage explanation. Updated all four locales (en/ja/zh-Hans/zh-Hant).
- All user-facing strings across practice, stats, journey, settings, Pokédex, Pasture, and nav surfaces are now routed through next-intl, making them translatable into all four supported locales (English, Japanese, Simplified Chinese, Traditional Chinese).

### Fixed

- Higher or Lower mini-game: the "Next pair" / "Play again" button now scrolls into view automatically after a guess, so it is reachable without manual scrolling on tall mobile viewports (iPhone 17 Pro and similar).
- Fixed mastery counts disagreeing across surfaces: "Mastery over time" chart, "Completion projection", "Records" (average days to mastery, most mastered in 7 days), Journey "Collection timeline", share card "Mastered" count, and Pokédex tile mastered styling now all apply the species-level rule, requiring both the name and reverse cards to clear the FSRS gate before a species is counted as mastered.

## [0.10.26] - 2026-05-30

### Changed

- Improved Japanese and Chinese onboarding wording for clarity and age-appropriate register.
- Progress bars on the Stats and Journey pages now emit consistent accessible meter semantics (`role="meter"` with `aria-valuenow`/`aria-valuemin`/`aria-valuemax` and an accessible label), improving the experience for screen-reader users.

### Fixed

- Streak protection tokens now bridge a multi-day absence in a single app open. Previously, the auto-spend logic only covered a one-day gap, so a user ill for several consecutive days would lose their streak despite holding enough tokens. The fix walks back across the full run of missed days and spends one token per day in a single pass (all-or-nothing: if the gap is longer than the balance no tokens are spent and the balance is preserved).
- Number formatting and pluralisation now respect the active locale. Counts on the Stats, Journey, Settings, and Pokédex pages were previously hardcoded to `en-GB`; review counts, card counts, streak labels, and similar strings are now formatted with `Intl.NumberFormat` (via `useFormatter` from next-intl) and pluralised with ICU plural rules in all supported languages, fixing grammatically incorrect output in Japanese, Simplified Chinese, and Traditional Chinese.
- Localised the sync status strings on the Stats page ("Last synced", "N cards may be out of sync", "Sync failed", "Not synced yet", "Retrying", "Retry failed") into Japanese, Simplified Chinese, and Traditional Chinese.

## [0.10.25] - 2026-05-30

### Added

- README now includes an animated GIF of the practice card flip (Pikachu front -> Reveal -> name + grade buttons), generated with `npm run animations`.
- Added a server-side weekly job (`reconcile_grade_log_orphans`) that auto-heals sync orphans: subjects with graduated grade_log entries but no card_reviews row are given a conservative placeholder row so future client reviews can restore correct FSRS state. Ships in dry-run mode by default; live activation is a deferred manual step after an observation period.
- Machine-translation banner dismissals now sync across devices. Dismiss the banner on one device and it stays hidden on others after the next sync pull.

### Changed

- Push reminders now honour each user's chosen notification hour. The pg_cron job runs hourly and the per-user UTC hour gate (added in #1315) activates for all users. Users with no preference continue to receive their reminder at 08:00 UTC as before.

### Fixed

- Structural sync errors on the card_reviews primary path (SQLSTATE 42P10 ON CONFLICT mismatch, and other schema errors) now surface in the Stats page sync banner immediately instead of being swallowed silently. The banner reads "Sync error: a schema mismatch was detected. Your progress is safe locally." and has no Retry button, since retrying a schema mismatch always fails. Previously, these errors were logged only as console.warn and were indistinguishable from transient network failures (the root cause of the 19-hour silent outage in #1344).
- Pokémon type-filter pill labels (Bug, Fire, Water, etc.) now localise when the app language is set to Japanese, Simplified Chinese, or Traditional Chinese. Previously they stayed in English after a locale switch.
- Fixed a silent bug where duplicate keys in a message catalogue (e.g. `practice.todayNew` appearing twice with different values) were invisible to the lint gate - JSON.parse kept only the last value, so the first was dead code. The `lint:i18n` gate now scans the raw text before parsing and fails with the full dot-path and both line numbers for any duplicate found in any locale file.
- Pokédex generation mastery count ("X / Y mastered"), Pasture biome stats labels, PastureZone landscape link and habitat names, practice scope section legends and preset labels, Stats trainer card, records, and streak protection labels, and Journey timeline, evolution wall, close-to-mastery, and milestone share button now all localise when the app language is switched.
- Pasture page now honours the active Pokémon name locale when computing mastered species. Switching to Japanese or Chinese in Settings correctly shows only cards mastered in that locale, instead of always showing the English count.
- Mastered Pokémon now appear in their correct biomes (Grasslands, Forest, Cave, and so on) instead of all falling into Wildlands. Previously, QA-seeded and freshly-loaded cards were missing habitat data, so every species defaulted to the "unknown" bucket and biome stats showed zero mastered.

## [0.10.24] - 2026-05-30

### Added

- Machine-translated the app UI message catalogues for Japanese (ja), Simplified Chinese (zh-Hans), and Traditional Chinese (zh-Hant), replacing all English placeholder values with locale-appropriate translations.
- Journey page now shows a "Close to mastery" section listing species where the name card is mastered but the reverse card still needs work, sorted by closest to the 21-day interval gate first.
- Stats page now shows a "By game" progress breakdown in a new Progress section, listing mastery percentage and count for each game (Red/Blue through Legends: Z-A), grouped by generation in expandable accordions.
- Pokédex grid now supports three sort orders: National Number (default), Alphabetical, and Closest to mastery (learning species ranked by review progress, mastered species first, locked species last). Sort is URL-driven and composes with all existing filters.
- Settings (Regional section) now has a "Daily reminder time" picker to choose your preferred hour for the daily practice notification. Full per-hour delivery will activate after a scheduled server update.
- Pasture: a "Next arrivals" strip below the biome grid shows up to 5 reviewed-but-not-yet-mastered species ranked by closest to mastery (highest reps, then nearest due date), giving a motivational forward-looking nudge.
- QA seed mode: a superuser-only developer tool that injects named scenario payloads into local storage for manual QA on preview deployments. Enable the "QA seed mode" flag in Settings > Advanced > Developer, pick a scenario, and click "Apply seed". Available scenarios: `fsrs-locale-mastery` (verify locale-aware FSRS reset), `optimiser-stress` (verify the FSRS optimiser endpoint), and `pasture-progression` (verify Pasture with real data). Local-only; sync write-guard prevents seeded data from reaching Supabase.
- Added `scripts/lint-i18n.mjs` message-catalogue completeness gate (`npm run lint:i18n`), wired into `npm run lint` and CI, to catch missing or extra keys across the `ja`, `zh-Hans`, and `zh-Hant` catalogues before they reach production.
- Added a dismissible machine-translation banner for non-English app locales, noting that the translation was created automatically and inviting feedback. Dismissed per locale and stored locally.
- Added an English-only notice at the top of the Privacy Notice and Terms of Use pages when viewing in a non-English locale, clarifying that the documents are authoritative in English only.
- Added full i18n catalogue keys for all user-facing strings across nav, auth, practice, settings, Pokédex, Pasture, Stats, Journey, error, onboarding, and banner namespaces, enabling the app language switcher to actually translate the UI.
- App navigation and sign-in now respect the chosen app language: tab labels, the brand name, nav aria-labels, and auth button text (Sign in / Sign out / Signing in / Continue with GitHub / Continue with Google) are all wired to the i18n catalogue.
- The onboarding modal now displays in the active app locale (Japanese, Simplified Chinese, Traditional Chinese). A machine-translation notice appears inside the modal for non-English locales.
- Wired all Pokédex and Pasture UI chrome strings to `useTranslations()` so switching the app language now translates filter labels, sort controls, search inputs, aria-labels, headings, and count phrases on both surfaces.
- Wired all Practice screen strings (review session, grade buttons, keyboard shortcuts, undo, loading, end-of-session states, cry card) to `next-intl` translations so switching the app language translates the Practice surface.

### Changed

- README screenshots now show a realistic lived-in state: Pikachu is always the practice card, Stats shows a 30-day grade history with a populated accuracy chart, Pasture shows 30 mastered species, and the Pokédex grid shows a mix of mastered / in-progress / locked tiles.
- FSRS optimiser now surfaces the HTTP status code when the server returns an unmapped error, making opaque failures diagnosable from a screenshot alone.
- Settings page strings wired to next-intl catalogue keys so switching the app language now translates section headings, labels, descriptions, and button text across the entire Settings page.
- QA seed: added "Mastery gaps" scenario that exercises the Pasture "Next arrivals" strip and Journey "Close to mastery" list with the specific in-between card states each feature requires.
- QA seed: added an active-seed indicator to the Settings panel; the selected scenario label is shown after applying and restored on remount, cleared when "Clear seed" is clicked.

### Fixed

- Pokédex detail page and Known Pokémon quiz now respect the Pokémon name locale setting (Japanese / Chinese) introduced in the Languages Labs flag. Previously, these surfaces rendered the English name directly instead of routing through the locale-aware hook.
- Stats, Journey, and error pages now use `useTranslations()` so switching the app language actually translates all headings, labels, and status messages on those surfaces.
- Language picker options now display each language in its own script (English, 日本語, 简体中文, 繁體中文) rather than English translations.
- Pokédex grid tiles now display localised Pokémon names when a non-English name locale is active (previously only the detail page applied the locale; the grid stayed English). Closes #1327.
- Pokédex sort selection (National Number / Alphabetical) is now persisted to localStorage and survives back-navigation to the grid. Closes #1314.
- Fixed an intermittent practice-page test failure that depended on the calendar day: the Practice smoke checks now recognise sprite-picker and multiple-choice cards as valid first cards, not just the flip card.

## [0.10.23] - 2026-05-29

### Added

- Per-locale FSRS rows: switching Pokémon name language now gives each locale an independent progress slate (review history is preserved and restored when switching back). Mastery, Pasture, Stats, and badges all scope to the active locale.
- Added a "Languages" Labs flag that reveals a locale selector in Settings, letting you view Pokémon names in Japanese, Simplified Chinese, or Traditional Chinese (machine-translated stubs; full translations coming in a follow-up).

### Fixed

- Fixed app language and Pokémon name language being controlled by a single selector: they are now independent settings (#1260). A user can keep the app UI in English while practising Japanese Pokémon names, or vice versa.
- Fixed evolution cards showing stale English names after switching Pokémon name locale: names are now resolved at render time so in-flight cards update immediately without a session rebuild (#1260).
- Bottom nav bar is no longer unresponsive on the all-caught-up screen when the Higher or Lower mini-game is visible.
- Fixed a rare sync gap where grades made near the end of a short mobile session could fail to reach cloud storage. The pending-grade queue is now written to localStorage before the unload beacon fires, ensuring the recovery path has the correct cards even if the beacon fails and the OS kills the page before the debounce timer runs.

## [0.10.22] - 2026-05-27

### Added

- Streak protection now records earn/spend events. The Stats page lists the last few, and a one-time message appears the first time a token is earned and immediately spent to cover a missed day so you know what happened.
- When verified typed entry mode is on, brand-new name cards now use multiple choice (sprite, four options) during the learning-step phase, then switch to typed entry once the card graduates. Easier introduction without losing the verification gate on mature cards.
- Optional verified typed entry mode for name cards. Turn on in Settings - Practice to type the name instead of grading yourself. Grades are decided automatically based on how close your answer is.
- First-visit load time reduced on WebKit (Safari). The bundled seed data chunk is now 1.2 MB instead of 2.9 MB after splitting out flavor texts and deduplicating evolution chains. Flavor texts are fetched in the background after first render so they don't block the practice session from starting.
- When you turn on Verified Typed Entry, you will see a brief explanation that new cards start as multiple choice during the learning phase and switch to typed entry once they graduate. A one-time tip also appears above the first multiple-choice card.

### Changed

- A species is now mastered when **both** its name card and its reverse card have reached the FSRS mastery gate (`reps >= masteryRepetitions` and `scheduledDays >= 21`). Previously only the name card was required.
- Reverse cards are now a required practice direction. The per-direction toggles for name and reverse have been removed from Settings. Evolution and cry remain opt-in. Existing users with reverse turned off will see reverse cards on their next session.
- Streak protection tokens can now be spent on consecutive days. The previous one-token-per-gap cap has been removed; scarcity (1 token per 30 review days, balance capped at 3) is now the only limit, so a 3-token balance bridges a 3-day gap.

## [0.10.21] - 2026-05-24

### Added

- Streak protection tokens. Earn one token for every 30 consecutive review days (capped at 3) and an unused token is spent automatically on a missed day to keep your streak alive, with no two protected days in a row allowed. Balance and history are shown on the Stats page.

### Fixed

- Monitoring no longer alerts on in-step cards: the grade_log vs card_reviews divergence check now applies a 2-day persistence window to the "row never written" query, and adds a second query that catches the "row exists but is stuck" failure shape.
- Monitoring divergence check: Option B now applies the same 2-day persistence window as Option A, so re-learning sessions after a pull-normalisation reset no longer trigger spurious "row stuck stale" alerts. Also documents Option A's 4-day detection floor in the script header.

## [0.10.20] - 2026-05-24

### Changed

- Added an end-to-end smoke test covering the reverse-card feedback delay setting.
- Tightened the storage-error banner unit test so it specifically exercises the grade-path failure rather than the mount-time path.

### Fixed

- The undo button no longer activates when a grade fails to persist; the visible state now matches the persisted state.
- Pasture tab no longer appears after mastering a non-name card (reverse, cry, or evolution). Affected users' nav state is reset automatically on next load.

## [0.10.19] - 2026-05-23

### Fixed

- Reverse card feedback delay control on the Settings page now only appears when reverse cards are enabled, matching the hide-when-off pattern used by every other per-reverse-card sub-setting.
- Removed a redundant `aria-label` from the reverse card feedback delay fieldset on the Settings page; the `<legend>` now provides the accessible name as per the ARIA spec.
- CI: Visual Regression and Integration Tests workflows no longer fail on the decide step when a PR contains a large sprite-file diff (e.g. a quality regen).

## [0.10.18] - 2026-05-23

### Added

- Settings - Audio: new "Reverse card feedback delay" control lets you shorten or disable the pause after tapping a sprite-picker answer. Options: Off (no pause), Fast (250 ms / 500 ms), Default (600 ms / 1200 ms). Existing users keep the original behaviour automatically.

### Changed

- Trimmed pre-generated sprite WebP quality from 75 to 65, saving roughly 2.4 MiB of repo size and bandwidth with no visible regression at the painted sizes the app uses.

### Fixed

- Stopped recording grade-log entries when the session cards blob fails to persist, preventing a split-write where the grade log advanced past the saved session.

## [0.10.17] - 2026-05-23

### Changed

- Practice: grading now swaps to the next card immediately, with saving the session, recording the review, and refreshing the bottom-tab badges all happening in the background. Reduces the perceived delay between grading and seeing the next card.
- Practice: added a "Wait for audio before next card" toggle in Settings (Audio section). When off, the next card appears immediately after grading and any in-progress cry or spoken name continues playing under it. Default on, preserving existing behaviour. Also tightened the sprite-decode ceiling on the grade critical path from 500 ms to 150 ms and removed two redundant settings reads per grade.

## [0.10.16] - 2026-05-22

### Fixed

- Fixed a sync glitch where closing one of two open practice tabs could allow a background cloud pull to fire in the remaining tab mid-session. The session-active flag is now a reference count so both tabs must close before background sync resumes.
- Offline download no longer stops when navigating to another page within the app. Starting a download and then going to Stats or any other section and back now shows live progress on return.
- Fixed offline sprite cache being progressively culled during a long offline session. The sprite cache entry cap was raised from 1,300 to 12,000 to accommodate the full offline-download pack (~9,225 URLs across all species and width variants), preventing broken images when practising offline after completing an offline download.
- Sprite images are now served as pre-generated static WebP files, eliminating Vercel Image Optimisation transformation costs.

## [0.10.15] - 2026-05-22

### Added

- New Offline section in Settings with a one-tap "Download for offline use" button. Pre-fetches every sprite and cry so you can practise without a connection. Shows progress, supports stop and resume, and skips already-cached assets.

### Changed

- Daily push reminders now respect your practice scope (gens, types, games, presets, form categories) so the "cards due" count matches what you'd actually see on device.
- Internal: share the card-eligibility predicate between the on-device PWA badge and the daily push reminder so future card-type additions only need to be wired in one place.
- PWA now updates silently in the background when you switch away from the tab, instead of showing a refresh banner. Mid-practice the update is deferred so an in-progress card is never interrupted.
- Show an offline-aware message on the error screen when you're not connected, with a clear "Go to practice" route to previously seen cards.

### Fixed

- Offline practice now correctly serves sprites and cries from the cache. Previously, optimised sprite URLs and cry audio fell through to the network-first bucket and failed offline.

## [0.10.14] - 2026-05-21

### Fixed

- Daily Web Push reminder now counts only cards matching the user's enabled card types and alternate-forms setting, and includes an estimate of new cards ready to practise, so the notified count aligns with what the Practice page shows.

## [0.10.13] - 2026-05-21

### Changed

- Stats and Journey pages now share a single memoised DashboardSnapshot computation via a React context provider, eliminating redundant work when both pages are mounted simultaneously.

### Fixed

- PWA badge and document-title badge now update reactively after grading a card on mobile Safari, and share queue-count computation with the Stats dashboard.
- Forecast bars on the Stats dashboard now count all eligible card types (name, evolution, reverse, cry), matching the today bar.
- PRs opened by the Visual Baseline Update workflow now run the full required CI check set on open. The regen commit no longer carries `[skip ci]`, and `visual-regression.yml` skips baseline-only diffs via `paths-ignore` instead.

## [0.10.12] - 2026-05-21

### Fixed

- The "today" bar in the Stats page due-forecast chart now shows the correct total number of cards due (matching the Practice page queue count), rather than the previously under-counted introduced name-cards-only figure.
- Visual regression diffs now download from CI artifacts: the `playwright-report/` upload was silently empty because the CI-only `github` reporter writes annotations rather than the HTML report directory. Run both reporters in CI and fail the upload loud if the directory is missing.
- Pasture nav guard now reliably appears on mobile-safari after earning a mastered card. The tab bar re-checks mastery whenever a session write commits to IndexedDB, not only on `storage` events (which WebKit does not reliably propagate to same-tab listeners).

## [0.10.11] - 2026-05-20

### Changed

- Replaced the four stacked onboarding banners on the Practice page (welcome, how-to-grade, add sound, guest storage notice) with a single one-time modal that opens on first visit and never reappears unless reset from Settings.
- Added a "Show onboarding guide again" entry under Settings so the welcome content remains discoverable after initial dismissal.
- The scope picker is now an accordion: Generation, Type, Groups, and Games each collapse independently, keeping the panel compact. Sections with an active filter open automatically.
- Games-axis bulk-select buttons now spell out game names (e.g. "Select Gold/Silver, Crystal") instead of "Select all games in Generation II", removing the label clash with the gens-axis Generation filter.

### Fixed

- PWA app-icon badge and document-title badge now respect all Settings eligibility filters (card direction toggles, alternate-form toggle, scope/presets), matching the Practice page queue count exactly.
- Daily push reminder now reads "N cards scheduled for today." instead of "N Pokémon ready for review.", accurately reflecting that the count is scheduled-due cards only and not the full session queue.
- The Journey collection timeline now shows day-by-day history for the past 90 days, so new users see one data point per active day rather than weekly jumps.
- The "today" bar in the due forecast now matches the Practice page queue total, correctly accounting for card-direction toggles, alternate-forms setting, and practice scope.

## [0.10.10] - 2026-05-20

### Added

- Practice scope can now be filtered by the game a Pokémon appears in. The scope picker has a new Games section that groups every game in the seed by generation (Pokémon Red/Blue through Pokémon Legends: Z-A), with marketing labels and a select-all toggle per generation.

### Fixed

- Practice page no longer requires scrolling on iPhone 17 Pro in default mobile bottom-nav mode (#1104, follow-up to #1087). The 100dvh page-height anchor (added for #1086 to keep the bottom tab bar in place) now lives on `<body>`, so the wrapper can shrink to fit alongside the top nav and any sibling banners instead of forcing every page to overflow by ~200px.
- Grade buttons now always render on a single row at mobile widths. Easy was wrapping to a second line on iPhone 17 Pro because the per-button minimum width plus gaps overshot the available width by ~10px; the row uses a four-column grid on mobile and falls back to the original wrap layout at sm+.
- The card no longer drifts upward when the user taps Reveal. The card region anchors the sprite to the top of its space on mobile, so the empty area sits below the card instead of being split above and below: revealing adds the name and Pokédex entry beneath the sprite without moving it.
- PWA app-icon badge now shows today's capped queue size (e.g. 10 new cards) rather than the full untouched backlog on a fresh install.

## [0.10.9] - 2026-05-20

### Added

- Daily review reminders for installed PWA users. Opt in from Settings on a signed-in installed app to receive one Web Push notification a day when you have Pokémon cards due for review.
- Due forecast bars on the Stats page now show a tap/hover popup with the date and card count, matching the behaviour of other Stats charts.
- Stats page now shows a hedged "first mastery in roughly N days" hint while you have introduced cards but no mastered cards yet, so the long road to the 21-day mastery floor is signposted instead of reading as broken.
- Settings now has a Quickstart quiz: tap the Pokémon you already know to fast-track them into the scheduler. Each pick graduates the card straight into review at a long initial interval, so you can skip the new-card queue for species you know cold.

### Changed

- Daily card order now differs across users: authenticated users are shuffled by their account ID, guests by a stable per-device token, so two people starting on the same day no longer see identical card sequences.
- Practice page now fits within the iPhone 17 Pro viewport (402x874 CSS px) without scrolling across all four card variants: forward, evolution, reverse picker, and cry.

### Fixed

- Bottom tab bar no longer jumps upward when navigating to the Pokédex detail page on iOS Safari. Short pages now fill the full dynamic viewport height, keeping the browser toolbar hidden and the nav bar anchored to the screen bottom.
- Practice: changing scope before grading any card now updates the displayed card immediately instead of leaving the previous, now out-of-scope card frozen on screen.

## [0.10.8] - 2026-05-19

### Added

- Card grading now triggers brief haptic feedback on Android (Vibration API) and iOS 17.4+ (system haptic via the checkbox switch technique). Feedback is skipped when the OS reduced-motion preference is active, and no-ops cleanly on browsers that support neither path.
- Swipe-to-grade gestures on the review card: swipe right for Good, left for Again, up for Easy, down for Hard. The card follows the finger with a visual drag affordance and a directional hint label; a snap-back animation cancels gestures that fall below the commit threshold. Gesture motion respects `prefers-reduced-motion`. Grade buttons remain the accessible fallback and are unaffected.
- Offline grades now replay via the Background Sync API on supporting browsers (Chromium on Android), so grades made offline are pushed to the cloud even if the app is closed before connectivity returns.
- Guest users now see a dismissible notice explaining that progress is stored in their browser only and how to protect it (add to Home Screen or sign in). The app also requests persistent storage to help prevent 7-day ITP eviction in iOS Safari.
- iOS PWA: branded splash screens now appear on cold launch instead of a blank white flash, covering all current iPhone sizes in portrait and landscape.
- Keyboard-driven review for desktop: Space or Enter reveals a card; 1/2/4/5 grade Again/Hard/Good/Easy; press `?` to open a discoverable shortcuts overlay.
- Wide-viewport layouts at `lg:`/`xl:` breakpoints: the Practice page gains a session-progress sidebar (grades reviewed today, accuracy, recent grade dots); the Stats page shows Accuracy and Activity sections side by side; the Pokédex grid adds a tenth column at `xl:`.
- Browser tab title now shows a `(N)` due-card count prefix when cards are due, updating live as cards are graded and clearing to the plain title at zero.

### Changed

- Stats page charts (Recharts) are now code-split and loaded lazily, reducing the initial JS bundle for users who never visit Stats.
- Desktop hover affordances: grade buttons, nav links, Pokédex grid tiles, and the review heatmap now have deliberate pointer-device hover feedback. Heatmap cells show a tooltip with the date and review count on hover. All hover styles are scoped to `@media (hover: hover)` to prevent sticky-hover artefacts on touch screens.

### Fixed

- Fixed iOS safe-area insets being ignored: added `viewport-fit=cover` to the viewport meta tag so `env(safe-area-inset-*)` resolves correctly on notched iPhones and iPads. The bottom tab bar and page padding now respect the home-indicator strip, and the Nav header now clears the status bar and Dynamic Island in standalone PWA mode, so no content sits under the status bar overlay.
- Suppress the native iOS grey tap-flash on touch (the app provides its own active/focus feedback).
- Pin rendered text size to authored size on iOS Safari, preventing landscape text inflation.
- Remove the double-tap-to-zoom delay on interactive elements; pinch-zoom is unaffected.
- Prevent iOS rubber-band pull-to-refresh when grading cards on the practice surface.

## [0.10.7] - 2026-05-19

### Fixed

- Pasture biome stats no longer undercount mastered Pokémon when the mastery repetitions threshold is set below 3. The redundant `isMastered()` re-check inside `biomeStats()` (which always used the hardcoded default of 3) has been removed; the function now trusts the pre-filtered input from its callers, which already honour the user's configured threshold.

## [0.10.6] - 2026-05-19

### Added

- Pokédex detail page now shows the next scheduled review date for started Pokémon: "Due today" when a card is overdue, or "Next review: in N days" for upcoming cards.
- Journey tab badge gallery now shows a "Next badge" proximity hint, naming the closest unearned badge and how many more Pokémon need to be mastered to unlock it.
- Session-end screen now shows a compact per-direction accuracy row (e.g. "Name 91% · Evo 74% · Cry 58%") so you can see at a glance which card type needs the most work, without visiting the Stats page. Only directions reviewed in the current session are shown.
- Practice scope: a new "Incomplete evolution chains" preset that targets evolution families you have started but not finished mastering, matching the Journey tab's Evolution Wall "In progress" filter.

### Fixed

- Fixed the share card hero disc: the large number and label are now vertically centred within the circle on both daily summary and milestone cards.

## [0.10.5] - 2026-05-19

### Changed

- Corrected the accent colours of the curated mascot themes so each reflects a real second colour of the Pokémon, reworked Gardevoir's palette to its green-and-white identity, and brightened the standard Poké Ball theme.

## [0.10.4] - 2026-05-18

### Added

- Practice cards now display a small "New", "Learning", or "Review" badge showing which queue the current card was drawn from.

### Changed

- Share image cards redesigned: gradient background using the active theme colours, large streak/milestone number in a central disc with a glowing ring, and a three-column stat row (Reviewed, New, Mastered). The old Wordle-style grade grid is removed.

### Fixed

- Fixed the milestone share card repeating the number (the count appeared both as the large figure and again in the label beneath it).

## [0.10.3] - 2026-05-18

### Changed

- "Share today" and journey milestone shares now generate a polished PNG image card (branded header, date, streak, stat counts, and a colour-coded grade grid) and share it via the Web Share API files support where available, with a PNG download and clipboard-text copy as fallbacks.
- Streak milestones revised so no gap between celebrations exceeds ~115 days: the set is now 3, 7, 14, 30, 60, 100, 150, 200, 250, and 365, then every 100 days beyond 365 (465, 565, ...) so consistent users are always celebrated.
- Streak milestone celebrations now scale with how rare the milestone is: light (3/7/14 days) shows a gentle amber burst, standard (30 to 250) a deeper amber banner, and major (365 and beyond) a gold gradient with a glow ring, more confetti, and milestone-specific copy (e.g. "One year." at 365).

### Fixed

- Fixed layout shift on the Journey tab where the collection timeline and evolution wall sections appeared blank then popped in after a cloud sync, pushing the badges section down.

## [0.10.2] - 2026-05-18

### Added

- Pasture: compact filter strip lets you narrow mastered Pokémon by type and by generation, matching the Pokédex filter conventions.
- The installed PWA app icon now shows a badge with the number of cards due today on supporting browsers (Chrome, Edge, Safari 16.4+).
- Journey page: milestone share card. When mastery crosses a round-number threshold or a generation is fully mastered, a banner appears below the Trainer Card with a one-tap Share button that uses the Web Share API (or clipboard fallback). Hidden during superuser sessions so fake mastery cannot produce a real share.
- Settings: signed-in users can download their full review history as a CSV file (date, Pokémon, card type, grade) via the Account & Data section. Satisfies GDPR right to data portability.

### Changed

- The three end-of-session screens (all caught up, new cards locked, daily review limit) are now a single unified component. The "Share today" button, "N cards due tomorrow" teaser, and card-types onboarding nudge now appear on every end state when applicable, not just the rarely-reached "all caught up" screen (#926, #914).
- When multiple card directions (name, reverse, cry) are enabled for the same species and both are still unintroduced, they are now introduced on the same day rather than independently consuming their per-type daily caps. This keeps directions in sync from day one and prevents the review queue from drifting unevenly across directions over time.
- Pokédex detail panel and Pasture sprite tiles now use the shared `next/image` sprite primitive with named size constants, giving them the same preload and decode-ahead benefits as the review flow.

### Fixed

- FSRS optimiser "Optimise now" button now shows a clear, actionable error message when the native optimiser cannot fit your data (keep studying and try again later), when your reviews haven't fully synced yet (sync first), or when saving the result fails - rather than the generic "Couldn't optimise. Try again later."
- Evolution and reverse-evolution card reveals no longer show a brief sprite pop-in. `handleReveal()` now runs a GPU decode step on the reveal-face sprite before flipping the card, matching the decode-ahead that `handleGrade()` already performs.

## [0.10.1] - 2026-05-17

### Changed

- Pokédex filter controls now open in a collapsible panel, collapsed by default, so the Pokémon grid is the first visible content on the page. An active-filter count badge appears on the toggle when filters are set while the panel is closed.
- Evolution wall on the Journey tab is now collapsed by default, showing only the families-completed summary; the full grid expands on demand via a keyboard-accessible disclosure toggle.

### Fixed

- Fixed an invalid `aria-controls` reference in the badge gallery toggle: the locked-badge list is now always present in the DOM (toggled with the `hidden` attribute) so the ARIA relationship is valid whether the panel is collapsed or expanded.
- Cry cards now correctly trigger the daily review wall and new-card locked screens when their daily caps are reached; cry progress (new introduced, reviews done) now appears in the end-state summary pill alongside name, evolution, and reverse counts.
- Pasture and the Pasture navigation links now honour a custom mastery-repetitions setting instead of always using the default threshold.
- The "new version is ready" banner now re-surfaces after you dismiss it with "Later", so a pending app update is no longer lost until the next full reload.
- Offline grades now sync automatically when the device reconnects: the app pulls the latest cloud state and then re-pushes any cards that failed while offline, without requiring a manual Retry or page reload.
- Higher-or-Lower: Pokémon names no longer briefly mismatch their sprites when "Next pair" or "Play again" is clicked, because sprites now render unoptimised so the decode pre-warm covers the exact URL the browser loads.
- Higher-or-Lower: Tabbing away and back after a loss no longer re-samples a new Pokémon pair, which previously swapped the tiles under the game-over banner.
- The "Share today" button on the all-caught-up screen now reappears after a reload, after navigating away and back, or when you reopen the app later in the day. It is gated on persisted completion state, reconstructing today's review summary from the durable grade log when the daily-summary record is unavailable.
- Added a passive hint on the practice screen explaining that the review queue surfaces only graduated cards, so a queue dominated by one card direction is expected behaviour. The hint is shown only when more than one card direction is enabled.
- Grades submitted while offline now survive a tab force-kill: the pending queue is persisted to localStorage and replayed on the next online reconnect or manual retry, so no reviewed cards are silently abandoned.

### Security

- Forced the build-time PostCSS dependency to 8.5.10 or newer via a package override, resolving a moderate XSS advisory in the copy nested under Next.js.

## [0.10.0] - 2026-05-17

### Added

- Offline support. When installed as an app, Poké Memory now caches its pages and Pokémon sprites, so you can run a practice session with no connection. A prompt appears when a new version is ready, so you can refresh to update without being stuck on a stale copy.
- Collection timeline scrubber on the Journey tab: drag left to replay how your collection was built week by week, drag right to see the projected forgetting horizon showing when each card's memory is expected to fade below your retention target.
- Evolution wall on the Journey tab: a scrollable gallery of evolution family trees where arrows light up as the corresponding evolution and reverse-evolution cards are mastered. Includes a "families completed: N / M" headline metric and filter tabs (All, In progress, Completed). Branching families such as Eevee and Wurmple render as proper fan-out trees.

### Changed

- Stats page gym-badge gallery now collapses locked badges behind a "View all badges" toggle, so earned badges appear at a glance without ~15 greyscale tiles pushing other content down the page.
- Weekly volume chart on the Stats page now shows partial history from your first complete week of reviews, rather than waiting for 12 full weeks before rendering anything. The empty-state message is also clearer when no complete weeks exist yet.
- Pokédex completion projection empty state now explains what is needed to unlock the projection (master a species and wait a week) instead of showing a bare "Not enough data yet" message.
- Re-enabling a disabled card type now preserves saved progress by default. A prompt lets you choose between resuming where you left off (the default) or starting fresh. Disabling a card type is non-destructive: your progress is kept in storage and ready when you re-enable.
- Stats: the accuracy-by-direction chart now hides card types with no review history, removing the permanent faint "no reviews" bars for directions you have never used or disabled before reviewing them. A direction that has history but is currently disabled in Settings keeps its bar and is labelled "(disabled)" so the data remains visible.
- New-card introduction now uses round-robin scheduling across all enabled card directions, so no single direction races ahead of the others day to day.
- Review history is now kept indefinitely in IndexedDB (no longer hard-trimmed to the last 365 days). Signed-in users already had full history in the cloud; this brings the local store in line. The localStorage fallback applies a quota-aware safety valve instead of a fixed date cut-off.
- Split the Stats page into two surfaces: **Stats** now shows only the analytical dashboard (accuracy sparkline, grade breakdown, retention indicator, difficulty histogram, due forecast, activity history, heatmap, struggling cards), grouped under clear section headings (Accuracy, Activity, Scheduling). A new **Journey** tab at `/journey` hosts the celebratory and narrative content: trainer card, gym badge gallery, current streak, records card, mastery rings, introduced ring, generation breakdown, and type breakdown.

### Fixed

- Due-forecast chart on the Stats page now correctly counts reviews due today for users whose local timezone is behind UTC. Previously, cards scheduled for "UTC today" appeared in tomorrow's bar instead of today's bar, making today's bar empty despite the Practice screen showing reviews due.
- Fixed 91 Pokémon alternate forms (including Pumpkaboo size variants, Rotom appliances, Therian formes, and others) that were misclassified as default forms in the Pokédex seed. With "Alternate forms" disabled these entries now stay hidden as expected.
- Eliminated sprite pop-in after grading: reverse-card picker tiles and the Higher-or-Lower mini-game now GPU-decode the next set of sprites before the transition, matching the instant paint already in place for flip cards (name, cry, evolution, reverse-evolution).
- Fixed a bug where a learning card whose timer expired mid-render could displace the card on screen before the user tapped Reveal, causing a mis-click on the wrong card.
- Higher-or-Lower minigame now respects the Alternate Forms setting and the active practice scope (gens, types, presets), so disabling alternate forms removes them from the minigame pool.

## [0.9.69] - 2026-05-17

### Added

- Stats: grade distribution chart showing Again/Hard/Good/Easy breakdown overall and weekly volume trend over the last 12 weeks.
- Stats: mastery over time chart showing cumulative species mastered as a cumulative area chart, with the satisfying "line goes up" view of long-term progress.
- Stats: added a daily activity chart showing reviews completed and new cards introduced per day over the rolling year.
- Stats: added a Pokédex completion projection showing an estimated date to master all species, based on the 28-day mastery rate. Requires at least 7 days of mastery history; shows a graceful "not enough data" state until then. Honours the `pretendAllMastered` superuser flag.

### Changed

- Stats: replaced flat mastery and introduced progress bars with animated radial progress rings.
- Stats: summary stat cards now count up from zero on load.
- Stats: accuracy sparkline now offers 7-day, 30-day, and 1-year rolling windows.

### Fixed

- `ReviewSession` now catches errors thrown by `nextReview` (e.g. a corrupt grade value) and shows a dismissible error banner rather than freezing the UI with locked grade buttons.

## [0.9.68] - 2026-05-17

### Fixed

- Fixed an unguarded runtime error in the scheduler where an invalid grade (e.g. from a corrupted payload) could reach the FSRS engine and produce an opaque crash; `nextReview` now throws a descriptive `RangeError` immediately.

## [0.9.67] - 2026-05-17

### Added

- Settings: signed-in users can now connect a second OAuth provider (GitHub or Google) to their account via "Sign-in methods" in Account & Data.
- New Stats charts: a per-card-direction accuracy breakdown, an FSRS difficulty histogram, and a recall-vs-target indicator.

### Fixed

- Audio-features onboarding nudge ("Add sound to your reviews") now appears during reverse-card (SpritePicker) practice, not only on flip-card reveal.

## [0.9.66] - 2026-05-16

### Added

- Added a plain-language privacy summary to the Privacy Notice page, written so younger users can understand what data the app collects and what controls they have.
- Added a formal Data Protection Impact Assessment (`docs/dpia.md`) covering the ICO's seven-step structure, produced as good practice under Standard 2 of the UK Children's Code.

### Changed

- Stats: "Struggling cards" now requires a minimum of 3 graduated reviews and a genuine struggle signal (at least one lapse, or FSRS difficulty 7 or above) before a card is listed. Freshly-introduced cards no longer appear as struggling.
- Removed em dashes from all user-facing copy, replacing them with commas, colons, parentheses, or spaced hyphens so the prose reads consistently across the app, page metadata, and the changelog.

### Fixed

- Reverse cards now speak the Pokémon name on answer when "speak name on reveal" is enabled, consistent with the other card types. When both cry and TTS are on, the name is spoken after the cry finishes.
- Grading a card no longer cuts off an in-progress Pokémon cry or spoken name. The session now waits for any playing audio to finish before advancing to the next card.
- Mobile bottom tab bar: tap targets now meet the 44pt Apple HIG minimum and extend into the iOS home-indicator safe-area inset, eliminating the dead tap strip below the icons.
- Bottom-nav (app-like) mode: the footer is hidden when the tab bar is active, resolving the overlap with the fixed bar. Privacy, Terms, and the fan-project disclaimer remain accessible via Settings, under About.

## [0.9.65] - 2026-05-16

### Added

- Added a self-serve "Delete account" action in Settings that erases all cloud and local data.
- Added a Terms of Use page, linked from the footer and cross-linked with the privacy notice.
- Adds a dismissible "Add to Home Screen" nudge shown after three visits on browsers that support PWA install.
- Added one-time contextual hints pointing new users to off-by-default audio and card-type features.

### Fixed

- Corrected the privacy notice sub-processor section: the “DPA in place” claim now applies only to Vercel and Supabase (true processors); GitHub and Google OAuth providers are now described as independent controllers, not sub-processors.
- Fixed a brief name/sprite mismatch when advancing pairs in the Higher or Lower mini-game.
- Fixed residual sprite pop-in when advancing to the next card in practice.

## [0.9.64] - 2026-05-16

### Added

- "Hear name" now plays pre-generated British English audio (Google Cloud Chirp 3 HD) for each Pokémon, with the browser's Web Speech API kept as an automatic fallback when no audio file is available.

### Changed

- Removed the "non-commercial" wording from the fan-project disclaimer in the README and privacy notice; the non-affiliation statement and sprite-provenance note are unchanged.
- Privacy notice and README now accurately list both GitHub and Google as sign-in providers; the privacy notice's sub-processor table gains a Google (OAuth) row and the signed-in copy no longer hard-codes GitHub.

### Fixed

- The "Share today" button now persists on the practice complete screen across page reloads until the next calendar day. Previously, refreshing the page after finishing a session caused the button to disappear.
- Practice cards now preload upcoming sprites in the background, so a new card's image appears immediately on grade or reveal instead of popping in after a delay.
- Reverse (sprite-picker) cards now play the Pokémon's cry at the answer-feedback moment when "Play cry on reveal" is enabled, matching the behaviour of name and evolution cards.
- Reverse-card picker tiles (the 2×2 sprite grid) now preload at the correct 150 px size, eliminating the pop-in delay when a new reverse card appears.

## [0.9.63] - 2026-05-15

### Added

- Privacy notice page at `/privacy` covering data categories, lawful basis, sub-processors, data-subject rights, ICO complaint route, and children's data; linked from the footer on every page.
- OpenGraph and Twitter/X social-preview image - link unfurls on Reddit, Discord, and social media now show the Poké Memory brand card.
- Non-affiliation disclaimer added to the site footer, README, and Privacy Notice: Poké Memory is an unofficial fan project not affiliated with Nintendo, Game Freak, or The Pokémon Company; sprite and species data sourced from PokéAPI.
- Privacy page: dedicated "Cookies and similar technologies" section (§4) documenting the PECR strictly-necessary position and confirming no consent banner is required.
- Added a `LICENSE` file (MIT) and a licence section in the README; bundled Pokémon assets are excluded and remain the property of their owners.
- Added `robots.txt` and `sitemap.xml` so search engines can correctly crawl and index the site. Added or improved page titles and descriptions for all seven routes (Practice, Pokédex, Pasture, Stats, Settings, What's New, Privacy). Set the canonical `metadataBase` to `https://pokememory.com`.

### Changed

- Mobile navigation now offers a fixed bottom tab bar (Practice / Stats / Pokédex / Pasture / Settings) as the default for new users. A toggle in Settings → Appearance lets you switch back to the classic hamburger menu at any time. Existing users who already had a settings record keep the hamburger menu unless they change the setting.

### Fixed

- Biome landscape view no longer double-rotates when the device is physically held in landscape - orientation is now detected live and the CSS rotation is skipped when the viewport is already landscape.

## [0.9.62] - 2026-05-15

### Added

- Settings page: search/filter input at the top lets you jump straight to a setting by name or keyword; matching sections auto-expand and non-matching sections are hidden; clearing the input restores the default collapsed view.

### Changed

- Alternate forms (regional variants, Megas, and other non-default forms) are now opt-in via a new Settings toggle ("Include alternate forms in practice"), defaulting to off. Existing users will no longer see form cards in practice until they re-enable this setting.
- On narrow viewports (below `md` breakpoint), the top nav now collapses into a hamburger button that opens an accessible slide-in drawer, keeping the header to a single line on mobile.
- Settings page reorganised into collapsible, categorised sections (Appearance, Practice, Audio, Account & Data, Advanced) that persist their open/closed state across page reloads. Hash deep-links (e.g. `/settings#onboarding-heading`) auto-expand the relevant category.

## [0.9.61] - 2026-05-15

### Added

- Pasture: tap the "Landscape" link on any biome to open a full-screen view of that biome rotated 90° - gives a wide landscape look regardless of how the phone is held.
- Pasture: each biome now shows a compact stats line (mastered count, % captured, latest addition) on the main page and a richer stats panel on the per-biome landscape view.

### Changed

- Practice sessions with an active scope now show a subtle "Finishing an in-progress card" hint when a mid-learning-step card from outside the scope appears, explaining the intentional behaviour rather than reading as a broken filter.

### Fixed

- Higher-or-Lower best streak now persists immediately when a new best is reached, so closing the tab or navigating away before clicking "Play again" no longer resets it to zero.

## [0.9.60] - 2026-05-15

### Added

- Show all gym badges on the Stats page - earned in colour, locked as greyed silhouettes with a vague hint to keep the criteria a discoverable surprise.
- Make struggling-card rows on the Stats page tap-through to the Pokédex detail page and tag each row with the card direction.
- Add a name-search bar to the Pasture page for quickly locating mastered Pokémon.
- Add a mastery-status filter to the Pokédex grid so users can isolate "type X, not yet mastered" combinations.

### Fixed

- Fix silent FSRS optimizer write-back failure caused by an unbound Supabase `rpc` reference.
- Show the sync-failure banner when the per-grade upsert path fails repeatedly, not just the unload path.
- Practice page now refreshes when a sign-in or visibility pull lands cloud progress that wasn't on this device yet. Previously cold-loading the PWA after completing cards on Safari would show "all cards new" until the user navigated away and back; the fix dispatches a targeted event from `pullAndMerge` only when the merge actually transitioned a card's `lastReview` or `firstSeen`, so no-op pulls stay silent and the reload cannot loop.

### Security

- Reject `reset_all_progress` calls that fire within 5 s of the previous one, blocking session-token replay attacks and accidental double-fires.

## [0.9.59] - 2026-05-15

### Changed

- Rewrite all 12 RLS policies on `card_reviews`, `streak_days`, `user_settings`, and `grade_log` to use `(SELECT auth.uid())` instead of `auth.uid()` directly. PostgREST now evaluates the auth function once per query rather than once per row, clearing Supabase advisor lint 0003 and improving plan quality on the larger tables.

### Fixed

- Sign-in conflict picker now acts on all synced data (cards, settings, streak, grade-log, regional prefs), not just cards. The picker also shows streak-day and grade-entry counts for each side so you have more signal to choose. Previously picking "Keep cloud" silently retained local settings/streak/grade-log and let them overwrite cloud on the next sync.
- Sync: settings pushes now send only the keys that changed since the last successful push from this device, rather than the whole JSONB blob. Two devices changing disjoint settings (themeIntensity on A, maxNewPerDay on B) no longer race to clobber each other.
- Stats: an open Stats mount now picks up cloud-side streak updates the same cycle they're pulled, instead of lagging by one full pull cycle. Same shape as the grade-log fix in #575.

### Security

- Pin `merge_user_settings`'s `search_path` to `''` and qualify table references with `public.`. Matches `reset_all_progress` (migration 018) and clears Supabase advisor lint 0011 for this function.
- `rls_auto_enable()` SECURITY DEFINER function is no longer callable via the REST API by `anon` or `authenticated`. The function is a leftover DDL event-trigger helper that operates on `pg_event_trigger_ddl_commands()` (no-op outside an event trigger), but exposing it via `/rest/v1/rpc/rls_auto_enable` was unnecessary attack surface. EXECUTE is now revoked from PUBLIC, anon, and authenticated; the function remains callable by privileged roles (postgres).

## [0.9.58] - 2026-05-14

### Changed

- Internal: signed-in destructive reset goes through a new `resetAllProgressEverywhere` orchestrator that wipes cloud first, then local, atomically. `clearLocalProgress` is now flagged in code as the guest-only path; signed-in callers using it directly would let the next sync push resurrect the cloud rows.

### Fixed

- Sync: background pull (`pullAndMerge`) now refreshes the JSONB settings blob on every cycle, not just on brand-new devices, using a per-device `lastSettingsPullAt` cursor compared against `user_settings.updated_at`. Theme intensity, mastery threshold, daily caps, practice scope, badges, FSRS weights and TTS prefs now propagate across devices the same way card progress does.
- "Force pull from cloud" on the Stats page now refreshes settings, regional prefs (timezone + date format), streak, and grade-log alongside card progress. Previously the button only pulled card_reviews, so theme intensity, mastery threshold, daily caps, badges, accuracy sparkline, heatmap, and current-streak number kept their local stale values.
- Sync: background pull (`pullAndMerge`) now pulls `streak_days` from cloud and union-merges with local. Streak data was previously push-only, so a second device with stale local always saw the wrong current-streak number until that device itself reviewed.
- Sync: background pull (`pullAndMerge`) now pulls `grade_log` from cloud and union-merges with local. Previously the accuracy sparkline, grade-breakdown bar, heatmap, and rolling-7-day on Stats were local-only - grades on another device never appeared until that other device itself opened Stats.
- Sync: stale-local resurrection-on-reset is now caught at the app layer too. `pullAndMerge` reads `user_settings.last_reset_at` (the schema marker added in #582) on every cycle and calls `clearLocalProgress` before merging when the cloud marker has advanced past what this device last reconciled. So when you reset progress on one device, the others now wipe their local state on the next sync - they no longer push pre-reset cards/streak/grades back into cloud, even before the DB-layer triggers would reject them.
- Sign-in conflict picker: "Keep cloud" now stamps `lastPullAt` after applying cloud data. Previously the cursor stayed null, so subsequent background pulls treated every local-with-progress card as authoritative and silently dropped cloud updates indefinitely.
- Superuser: turning the last flag off (or re-locking the chord while flags were on) now pulls and applies settings, regional prefs, streak, and grade-log from the cloud alongside cards. Previously a QA session that locally changed any of those four left them dirty after exit; only cards were repudiated.
- Sync: partial-failure unload pushes are no longer silently reported as success. The `visibilitychange` handler now uses `fetch` with `keepalive: true` so the server's response code is observable, and the route retries each batch up to three times before declaring failure. `pagehide` still uses `sendBeacon` (page is tearing down - response code unobservable by definition) and remains best-effort.

### Security

- Sync: schema-level guard against the delete-resurrection class. `user_settings.last_reset_at` is stamped atomically by `reset_all_progress`, and BEFORE INSERT triggers on `card_reviews`, `streak_days`, and `grade_log` reject any row dated before that timestamp. A stale device pushing data from before a reset can no longer silently resurrect rows in cloud - the relevant insert will fail with a check_violation that the client surfaces as a sync failure rather than treating as success.

## [0.9.57] - 2026-05-14

### Added

- The all-caught-up completion screen now shows how many cards are due tomorrow, giving a concrete reason to return.

### Fixed

- DB now rejects out-of-range `stability` or `difficulty` values on `card_reviews` with a constraint violation rather than silently storing them.
- `streak_days` now rejects inserts with `review_date` more than one calendar day ahead of UTC today at the database layer, preventing a buggy client from inflating the streak. The `+1` grace window accommodates UTC+14 clients whose local "today" can be ahead of UTC.
- Pasture page now reacts to the `clearLocalProgress` synthetic storage event and re-renders immediately when local progress is cleared, matching the pattern used by Stats and Pokédex.
- Persistence validator now accepts reverse-evolution cards. Previously every saved session containing a rev-evo card failed schema validation on load, causing the practice page to silently rebuild fresh state on every reload - local progress would re-appear as "new" cards even though the cloud was correctly storing it.
- Defensive fallback in `saveSession`: a silent IndexedDB write failure no longer reports success and loses the write - falls back to localStorage instead.

## [0.9.56] - 2026-05-14

### Added

- New "What's new" page at `/whats-new` lists recent releases with their changes. A small pill in the nav surfaces an unseen-release indicator and disappears once the page is visited; the footer also gains a permanent "What's new" link and a version chip. First-time users have their last-seen marker silently seeded so they don't get bombarded with retroactive release notes (#502).
- Day boundaries (today / streak / daily review limit) now roll at the user's local midnight instead of UTC. A new timezone setting on the Settings page is auto-detected on first sign-in and editable.
- Added a date format setting (DMY / MDY / ISO) on the Settings page with live preview, defaulting from browser locale detection. The UI no longer leaks French/German/etc. month and weekday names - all date rendering is English (en-GB locale).
- Add `applyCloudAuthoritative` helper so cloud state is the sole source of truth during superuser exit cleanup and the "Keep cloud" conflict-picker path - cards absent from the cloud now return to initial state instead of retaining local progress.

### Changed

- Auto-review CI now surfaces divergent verdicts: if the review sub-agent posts two `<!-- auto-review:N -->` comments for the same cycle and one of them is missing the SHA marker, the workflow fails the check with the orphan URLs so the inconsistency is forced into the open instead of silently shipping conflicting reviews.
- Updated `docs/sync.md`, `docs/persistence.md`, `AGENTS.md`, `.claude/agents/supabase-expert.md`, `.claude/agents/data-coder.md`, and `lib/sync/cloud.ts` JSDoc to cover migrations 012-019 accurately. Headline corrections: removed the long-standing references to a `useManualSync` hook that never existed (replaced with the real `pullAndMerge` + `AutoSyncOnChange` + `useRetryPush` paths); corrected `seen_in_pasture` semantics (Pasture-page tap clears the new-arrival sparkle, not a Higher-or-Lower scout action); shifted the new-table RLS template to an append-only SELECT + INSERT baseline with opt-in UPDATE/DELETE to match migration 018; named the `reset_all_progress` SECURITY DEFINER RPC as the sole destructive path for append-only tables; corrected the `CloudRow` JSDoc anchor from migration 010 to migration 012; documented the new `timezone` + `date_format` scalar columns on `user_settings` (migration 019) and the `seen_in_pasture` one-way trigger guard (migration 017); clarified the date-handling note (FSRS scheduling stays UTC; user-facing day boundaries are timezone-aware).

### Fixed

- DB regression trigger now rejects `card_reviews` updates that decrease `reps` or `lapses`, blocking a class of sync-bug clobbers that would degrade FSRS scheduling state.
- DB regression trigger now rejects `card_reviews` updates that drop `scheduled_days` when `last_review` didn't advance, blocking same-day stale-state clobbers without breaking real Again grades.
- DB regression trigger now rejects `card_reviews` updates that flip `seen_in_pasture` from `true` to `false` - there's no legitimate "un-acknowledge" path, so this transition was always a sync bug.
- The Stats page now hydrates from the cloud when you're signed in, so a corrupted local session no longer renders misleading stats. Also adds a "Force pull from cloud" recovery button that replaces local with cloud truth.
- "Reset all progress" now clears the IndexedDB review session and grade log too - after the #486 storage migration, IDB state survived a reset and Stats / Pasture / Pokédex continued to render pre-reset progress. Fixed by making `clearLocalProgress` async and deleting the IDB keys before dispatching a synthetic storage event so same-tab listeners re-read empty state.

### Security

- Lock down `grade_log` and `streak_days` to append-only at the DB layer (drop UPDATE/DELETE RLS policies). The "Reset all progress" Settings button now routes through a single `reset_all_progress` SECURITY DEFINER RPC that wipes the user's own rows in `card_reviews`, `grade_log`, and `streak_days` atomically. Previous behaviour only deleted `card_reviews` rows.

## [0.9.55] - 2026-05-14

### Fixed

- Tinted/full theme intensity is now restored within the first frame after page load, eliminating a ~2-second delay before the mascot palette was applied on return visits (#506).

## [0.9.54] - 2026-05-14

### Fixed

- The "speak name on reveal" setting now fires on the very first card. Previously the browser's autoplay policy required a manual tap of the speaker icon on the first card before audio would play (#479).

## [0.9.53] - 2026-05-14

### Fixed

- Multiple-choice option positions now re-shuffle every time a card is shown. Previously the correct sprite (or name) stayed in the same slot across learning-step replays and within-session reviews, letting users memorise the slot instead of the Pokémon (#496).

## [0.9.52] - 2026-05-14

### Fixed

- Review session and grade log now stored in IndexedDB instead of localStorage, eliminating the "Progress saving is disabled - storage is full" banner for users who hit the 5 MB localStorage quota.

## [0.9.51] - 2026-05-14

### Fixed

- Pokédex no longer reveals alternate forms for species you haven't seen yet. The alt-form dropdown on a form's own page now lists the parent + sibling forms instead of itself (#484).

## [0.9.50] - 2026-05-14

### Changed

- The Higher-or-Lower mini-game now shuffles tile positions between guesses so the answer can't be memorised by position (#487).

## [0.9.49] - 2026-05-14

### Changed

- Internal: finalised the card-identity migration. `card_reviews.pokemon_id` and `grade_log.card_id` are gone, replaced by `(card_type, subject_key)`. No user-visible behaviour change (#462).

## [0.9.48] - 2026-05-14

### Changed

- The FSRS optimizer now persists weights atomically via a new `merge_user_settings` SQL function instead of read-merge-write. No user-visible behaviour change (#392).

## [0.9.47] - 2026-05-13

### Fixed

- Fixed Settings numeric fields (new cards per day, reviews per day, mastery threshold) snapping back when deleting digits mid-edit - e.g. erasing "10" to type "5" now works correctly.

## [0.9.46] - 2026-05-13

### Added

- Pasture sprites now wander slowly within their biome and occasionally jump. Honours `prefers-reduced-motion` - sprites stay still when the OS setting is on (#402).

## [0.9.45] - 2026-05-13

### Added

- Settings → Audio now lets you pick a TTS voice, speech rate, and volume for the Hear-name button. Voice list is sourced from the browser; defaults preserve current behaviour (#429).

## [0.9.44] - 2026-05-13

### Changed

- Run Playwright E2E as a CI job on every PR (chromium + mobile-safari/Webkit, against `next start` on localhost) so coverage no longer depends on the auto-review → preview-deploy chain (#463).

## [0.9.43] - 2026-05-13

### Fixed

- Stats page "Last synced" now updates when auto-sync (settings, streak, grade-log, per-grade cards) succeeds, not only after a manual sync or tab close (#467).

## [0.9.42] - 2026-05-13

### Changed

- Evolution cards now match a types-only practice scope via their pre-evolution's types (e.g. Charmander → Charmeleon appears under a Fire scope) (#426).

## [0.9.41] - 2026-05-13

### Changed

- Pokédex detail page now shows both a name-pronunciation button and a cry button on the main Pokémon and on each alternate form, with disambiguated aria-labels (#466).

## [0.9.40] - 2026-05-13

### Added

- ~149 alternate Pokémon forms (Alolan/Galarian/Hisuian/Paldean regional variants, Deoxys/Rotom/Tauros formes, Ogerpon masks, Cap Pikachus, partner Pikachu/Eevee, Meowstic-F, Indeedee-F, and more) now appear in the Pokédex with their own sprites and cries, and surface as their own SRS cards in practice. Mastery counters split into base species and forms; the practice scope picker has a new "Alternate forms" axis for opt-in/out.

## [0.9.39] - 2026-05-13

### Changed

- E2E smoke tests updated for alternate-form surfaces: killed hardcoded `1025` literals in minigame fixtures (now seed-driven), added coverage for the "Has alternate forms" Pokédex filter chip, form-name search ("alolan"), the "Default form only" practice-scope radio, and the Forms section on the Raichu detail page.

## [0.9.38] - 2026-05-13

### Added

- Pokédex now surfaces alternate forms on species detail pages: each non-default form (regional variants, formes, etc.) appears as a collapsible block with sprite, types, and cry preview.
- Search in the Pokédex now matches alternate-form display names - typing "alolan" surfaces Raichu, Vulpix, Sandshrew, and other Alolan species tiles.
- New "Has alternate forms" chip in the Pokédex filter bar narrows the grid to species that have at least one non-default variety.

## [0.9.37] - 2026-05-13

### Added

- Seed pipeline now emits form-aware evolution edges: `evolution_details[].region` tags in the PokéAPI chain JSON produce additional chain nodes using form pokemon IDs (e.g. Hisuian Quilava → Hisuian Typhlosion alongside the default Quilava → Typhlosion edge). Edges dedup on `(fromId, toId)`.

## [0.9.36] - 2026-05-13

### Changed

- Stats now bucket alternate-form cards by species generation (Alolan Raichu counts as Gen I). TrainerCard splits base-species mastery from forms mastered.

## [0.9.35] - 2026-05-13

### Added

- Practice scope now includes an alternate-forms axis: "Include all" (default), "Default form only", or "Choose categories" (regional, forme). The filter updates the live card count and is persisted and synced across devices.

## [0.9.34] - 2026-05-13

### Added

- Practice now includes alternate-form name/reverse/cry cards once the seed update lands.

## [0.9.33] - 2026-05-13

### Added

- Internal: seed pipeline can now enumerate alternate Pokémon forms - no user-facing surface until follow-up PRs ship UI and card generation.

## [0.9.32] - 2026-05-13

### Changed

- Refactor card identity from integer `pokemon_id` to `(card_type, subject_key)` string pair; sync conflict key updated to the composite natural key (behavior-preserving, no user-visible change).

## [0.9.31] - 2026-05-13

### Changed

- Internal: documented the `(card_type, subject_key)` card identity model and sidecar pattern in `AGENTS.md`. No user-facing surface; this lands the decision record ahead of the schema refactor.

## [0.9.30] - 2026-05-13

### Changed

- Hear-name TTS now applies phonetic respellings for ~145 commonly-mispronounced Pokémon (Mewtwo, the Eeveelutions, Rayquaza, the legendary trios, Ho-Oh, Lugia, the Tapu guardians, Galar and Paldea legendaries, and Pokémon with hyphens, accents, or gender-symbol names like Nidoran♀/♂), so default `en-GB` system voices say them noticeably better.
- TTS now ranks installed system voices by quality tier - Premium and Siri voices are preferred over Enhanced, which are preferred over the default Compact voice. If you have downloaded a higher-quality British English voice on your device, the app picks it up automatically.
- Settings → Audio shows a dismissible hint when the picked TTS voice is the low-quality "Compact" tier, pointing at the device-level setting that downloads a Premium / Enhanced voice.

## [0.9.29] - 2026-05-13

### Fixed

- Sign-in popup no longer overflows the viewport on wider mobile devices (e.g. iPhone 14 Pro Max) where the header doesn't wrap and the trigger sits at the right edge. The panel is now pinned to the viewport's right edge on mobile instead of anchoring to the trigger. (#441, follow-up to #406)

## [0.9.28] - 2026-05-13

### Added

- First-run onboarding: a welcome callout on the home page, one-shot hints on Practice / Stats / Settings explaining the grade buttons, mastery, and recall target, plus a plain-English FSRS explainer with a "Reset onboarding tips" button under Settings (#433).

## [0.9.27] - 2026-05-13

### Changed

- Practice end-state pill now labels the per-direction counts as "Done today" and uses "reviewed" so it's clear the numbers reflect work completed today rather than what's coming next.

## [0.9.26] - 2026-05-13

### Added

- Gym badges (#420): earn hidden badges when you fully master a themed group of Pokémon - gym leaders, starters across five regions, Legendary Birds, Legendary Beasts, the Lake Trio, and the Eeveelutions. Earned badges appear on the Trainer card and a reveal toast fires the moment you unlock one. No checklist, no progress bar - discovery is the fun.

## [0.9.25] - 2026-05-13

### Fixed

- Superuser: a theme picked while `pretendAllMastered` was on is now cleared when the flag is turned off (or superuser is locked), instead of silently persisting with no UI to remove it.

## [0.9.24] - 2026-05-13

### Added

- Added a "Hear name" button (🔊) that speaks the Pokémon's English name using the browser's built-in text-to-speech engine, making it easier for non-English speakers to learn correct pronunciation. The button appears on every practice card direction - name cards (post-reveal), evolution and reverse-evolution cards (next to both the prompt name and the revealed answer), sprite-picker reverse cards (next to the prompt name), and cry cards (post-reveal) - and on Pokédex detail pages. A "Speak name on reveal" setting (default off) lets the name be read automatically on every card flip; when "Play cry on reveal" is also on, the cry plays first and the spoken name follows it so the two no longer overlap.

## [0.9.23] - 2026-05-13

### Added

- Streak milestone celebration: a confetti burst and "X-day streak!" banner fires once when you cross 3 / 7 / 14 / 30 / 100 / 365 review days. Honours `prefers-reduced-motion`. (#419)

## [0.9.22] - 2026-05-13

### Added

- Added a 7-day server-side cooldown to the FSRS weight optimizer to prevent redundant CPU-bound runs; the UI now shows when the next optimization is available.

## [0.9.21] - 2026-05-13

### Changed

- Disable pinch-zoom in the installed PWA (and browser viewport) so accidental zooms no longer throw off the layout. OS-level accessibility zoom still works.

## [0.9.20] - 2026-05-13

### Fixed

- Stats page: review activity heatmap now scales to fit narrow viewports instead of requiring a horizontal scroll on mobile.

## [0.9.19] - 2026-05-13

### Changed

- Removed the manual Sync button from Stats. Background sync paths (per-grade push, unload safety-net, visibility-pull) now handle all cases. When the unload beacon fails, the Stats sync status line becomes a one-click Retry that re-pushes only the failed cards - no pull, no full-sweep.

## [0.9.18] - 2026-05-13

### Changed

- Overhauled theming: light mode now has an off-white body and surfaces carry a faint mascot wash; dark mode buttons and surfaces have stronger contrast against the body; the chosen mascot's palette now drives focus rings, primary CTAs, progress fills and stats type bars in addition to the nav. Added a "Theme intensity" setting (Subtle accents / Tinted backgrounds / Full mascot theme) so users can dial how loud the mascot theming is. Grade buttons (Again/Hard/Good/Easy) now use saturated colour fills with a backdrop-agnostic outline. New brand-default Poké-ball-red palette gives accents even before any mascot is mastered. Added a faint mascot/Poké-ball watermark at higher intensities, and a hidden Theme audit page (linked from the Developer section) for previewing every mascot × intensity × colour scheme combination.

## [0.9.17] - 2026-05-13

### Changed

- Review cards now show a direction badge ("Evolution" / "Pre-evolution" / "Name this Pokémon" / "Pick the sprite" / "Name from cry"), and evolution-style cards render a structural "from → to" layout so the card type is obvious at a glance.

## [0.9.16] - 2026-05-13

### Fixed

- Sign-in popup no longer renders off-screen on narrow viewports - the panel now hangs from the left of the trigger on mobile and clamps to the viewport width.

## [0.9.15] - 2026-05-13

### Added

- README user-count badge refreshed daily by a GitHub Actions workflow against the Supabase Management API.

### Changed

- Pasture: each habitat now renders an illustrated SVG biome scene (sky, terrain, props) instead of a flat-tinted band, with sprites clustered on the ground and scaled by depth.

## [0.9.14] - 2026-05-13

### Fixed

- Settings → About now reflects the latest released version after a release lands. The Vercel ignored-build-step was skipping `chore(release):` commits, but `next.config.ts` bakes `pkg.version` into the bundle, so production was always one release behind.

## [0.9.13] - 2026-05-13

### Fixed

- Superuser **Pretend all mastered** now reveals the Pasture nav link too - previously the link was hidden until the user had a real mastered card, so the cheat had nothing visible to navigate to.

## [0.9.12] - 2026-05-13

### Fixed

- Sign-in and Sync Now on a device without prior local data no longer silently drop reverse and cry cards. The brand-new-device seeding paths now pull cloud settings before building the base session so all enabled card types are included in the merge.

## [0.9.11] - 2026-05-13

### Added

- Personalize my schedule: signed-in users with 200+ reviews can now run a one-click FSRS weight optimizer from Settings, tuning the scheduler to their own memory.

## [0.9.10] - 2026-05-13

### Fixed

- The Higher-or-Lower mini-game now appears on the daily new-card and review caps, not just on a pure all-caught-up session. Reverse-evolution cards now also feed into the seen-Pokémon pool (#386).

## [0.9.9] - 2026-05-13

### Fixed

- Superuser **Pretend all mastered** now populates the pasture with every species, not just those already in localStorage.

## [0.9.8] - 2026-05-13

### Fixed

- Remove orphan cloud rows from the pre-#344 evolution-card scheme so previously-graded evolution cards no longer reappear in the review queue.

## [0.9.7] - 2026-05-13

### Changed

- Superuser mode now exposes per-behaviour flags via a Developer section on the Settings page. The first flag, `pretendAllMastered`, correctly renders the Pasture, Stats (mastery bar, generation breakdown, trainer level, type breakdown), Records & milestones, and the mastered-Pokémon theme picker as fully mastered - previously these surfaces ignored superuser. While any flag is on, sync to the cloud is paused so QA state can't leak into real data; turning off the last flag restores cloud state.

## [0.9.6] - 2026-05-13

### Changed

- Updated README and CHANGELOG to point users at `pokememory.com` (the canonical domain) instead of the stale `poke-memory-alpha.vercel.app` preview URL.

## [0.9.5] - 2026-05-13

### Fixed

- Pasture nav link appears immediately after mastering your first Pokémon - no page reload required (#376).
- Pasture detail popover no longer shifts the date back a day for users west of UTC (#374).
- Tapping a Pokémon while its detail popover is open now closes the popover and plays the cry, instead of being a dead tap (#375).
- Pasture detail popover labels the displayed date as "First seen" instead of "Mastered" - it shows the date of first review, not the mastery threshold crossing (#374).

## [0.9.4] - 2026-05-13

### Fixed

- Browser tab now shows the full Pokédex favicon (with indicator lights) instead of the simplified red-and-blue mark. The 32×32 `icon.tsx` route has been removed; browsers now downscale the 192×192 `icon2.tsx` for tabs.

## [0.9.3] - 2026-05-13

### Added

- CI gate (`version-bump-gate.yml`) blocks PRs that request a non-patch version bump unless they carry the `version-bump:approved` label.

## [0.9.2] - 2026-05-13

### Changed

- Vercel preview deployments are now gated on a green CI run plus an LGTM auto-review verdict on the same commit, eliminating wasted builds on intermediate fix commits. Maintainers can comment `/preview` on a PR to bypass the gate for mid-iteration peeks.

## [0.9.1] - 2026-05-13

### Fixed

- Manual Sync no longer overwrites today's local grades when cloud is stale. The Stats-page Sync button now uses the same protective merge rule as the background pull - local progress since the last anchored pull is preserved, and the merged result is pushed up so cloud catches up.

## [0.9.0] - 2026-05-13

### Added

- Sign in with Google as a second OAuth provider alongside GitHub. The sign-in button now opens a picker with both options.

## [0.8.8] - 2026-05-13

### Fixed

- Sync no longer rewinds today's reviews on PWA cold reopen. `useManualSync` now persists `lastPullAt` after a successful pull, and the background-pull merge keeps any card with local progress when `lastPullAt` is null instead of unconditionally taking the cloud row.

## [0.8.7] - 2026-05-13

### Added

- Higher-or-Lower base-stat mini-game on the "All caught up!" screen. Pick which Pokémon has the higher stat; ties count as correct. Best-ever streak persists across devices.

## [0.8.6] - 2026-05-13

### Fixed

- Automated commits from `auto-pr`, `auto-release`, `auto-resolve`, and `auto-issue` now show `poke-memory-bot[bot]` as author instead of `claude[bot]`.

## [0.8.5] - 2026-05-13

### Changed

- Streak now requires at least 5 graded cards in a day (or all due cards cleared) to count, so a single tap no longer maintains a streak.

## [0.8.4] - 2026-05-13

### Changed

- Trainer card now shows a progress line ("N / M mastered · X to Lv K+1") and a tooltip explaining what drives your trainer level.

## [0.8.3] - 2026-05-13

### Added

- Reverse-direction evolution cards: opt-in card type that quizzes the opposite direction of every forward evolution edge ("Which Pokémon evolves into Jolteon if you use a Thunder Stone?"). Enable from **Settings → Reverse-evolution cards**. Shares the same daily new/review budget as forward evolution cards.

## [0.8.2] - 2026-05-13

### Removed

- Removed the half-built "Audio mode" pill from the practice page. The pill only rendered on reverse cards (where it had no audible effect because reverse cards never reach the reveal step), and on name/evolution cards the cry was already covered by the existing **Settings → Play cry on reveal** toggle. The wake-lock affordance will return when proper hands-free audio mode is implemented as part of a future change.

## [0.8.1] - 2026-05-13

### Fixed

- Sync: pull cloud state automatically on sign-in or cold-load while authenticated, so a fresh device immediately reflects today's progress instead of showing the seed session as "all new cards" until the user manually syncs.

## [0.8.0] - 2026-05-13

### Added

- Practice scope (generations, types, presets) is now persistent and synced - set it on one device and it follows you across devices. Cards outside the active scope are paused: their review dates shift forward by the time they were hidden, so removing the scope doesn't drop a pile of overdue reviews on you and FSRS doesn't treat the gap as forgetting.

## [0.7.21] - 2026-05-13

### Changed

- Evolution cards now ask one question per branch, with the trigger named in the prompt - `What does Eevee evolve into using a Thunder Stone?` → Jolteon. Branching pre-evolutions (Eevee, Tyrogue, Slowpoke) become several independently-gradeable cards instead of one card revealing every branch at once.
- One-time reset: evolution-card FSRS progress is cleared on first load after this release; name, reverse, and cry cards are untouched. Existing cloud rows for the old per-pre-evo cards are orphaned in place (no destructive cloud writes).

## [0.7.20] - 2026-05-13

### Fixed

- Practice page now fits on mobile viewports (e.g. iPhone 17 Pro) without scrolling - tightened padding, gaps, and sprite size on small screens.

## [0.7.19] - 2026-05-12

### Added

- New third card direction: cry → name. Audio plays as the prompt; tap Reveal to see the sprite and name. Toggle on under Settings → "Cry → name cards". Species without a cry are skipped automatically. Each direction is scheduled independently.

## [0.7.18] - 2026-05-12

### Added

- New "Audio mode" toggle on the Practice page. When on, the screen stays awake via the Wake Lock API and the Pokémon cry plays automatically on reveal regardless of the standalone Cry-on-Reveal setting.

## [0.7.17] - 2026-05-12

### Added

- Practice page now has a Scope control to narrow a session to specific generations, types, or preset groups (Starters, Legendaries). Out-of-scope cards' due dates continue advancing; the scope persists across reloads and clears in one click.

## [0.7.16] - 2026-05-12

### Added

- After completing a session the Practice page now offers a "Share today" button. It generates a spoiler-safe text summary (counts plus a Wordle-style grade-colour grid) and uses the Web Share API on mobile or copies to the clipboard on desktop.

## [0.7.15] - 2026-05-12

### Added

- The Practice page now has an "Undo last grade" affordance (button + ⌘/Ctrl+Z) that reverts the most recent grade, restores the session tally, and returns to the just-graded card. The undo expires once the next card is graded.

## [0.7.14] - 2026-05-12

### Changed

- Learning and relearning steps now adapt to FSRS difficulty: easy cards (difficulty ≤4) graduate after a single 1-minute step, medium cards keep the existing 1m/10m default, and hard cards (≥8) get an extra step (1m/5m/15m for learning; 5m/15m for relearning).

## [0.7.13] - 2026-05-12

### Added

- Settings page now exposes a recall-target slider (80%–97%, default 90%) that controls FSRS's desired retention rate. Lower targets schedule fewer reviews; higher targets schedule more.

## [0.7.12] - 2026-05-12

### Added

- Added a snapshot-based scheduler evaluation harness in `lib/srs/eval.ts`. Five fixture review lives are replayed through `nextReview` and their traces are pinned with `toMatchSnapshot`, so any future scheduler change surfaces as a reviewable diff.

## [0.7.11] - 2026-05-12

### Added

- Stats page now opens with a Trainer card: GitHub handle (or "Trainer"), level derived from total mastered, and a row of generation badges that light when a gen is fully mastered.

## [0.7.10] - 2026-05-12

### Added

- Stats page now includes a GitHub-style review activity heatmap covering the last 365 days, with intensity bucketed by daily review count.

## [0.7.9] - 2026-05-12

### Added

- Stats page now has a Records card showing longest streak, best review day, avg days to mastery, and most cards mastered in a 7-day window.

## [0.7.8] - 2026-05-12

### Added

- Stats page now includes a "By type" 18-cell grid showing mastered-by-type with the same colour palette as the Pokédex type chips.

## [0.7.7] - 2026-05-12

### Added

- Stats page now shows a 30-day accuracy sparkline plus a 7-day rolling accuracy headline, sourced from the grade log.

## [0.7.6] - 2026-05-12

### Changed

- The Stats page now shows a 14-day due-forecast bar chart instead of the today/tomorrow card pair, so heavy days ahead are visible at a glance.

## [0.7.5] - 2026-05-12

### Changed

- Generation rows on the Stats page are now full-row links to the matching Pokédex view (e.g. clicking "Generation 1" opens the Pokédex filtered to Gen 1).

## [0.7.4] - 2026-05-12

### Changed

- Settings, streak, and grade-log changes now sync to the cloud immediately instead of waiting for the next manual Sync. Saving a setting, recording a review, or grading a card pushes the change in the background.

## [0.7.3] - 2026-05-12

### Added

- Grade history (the 365-day rolling log that feeds stats analytics) now syncs to Supabase. A logout/login cycle no longer erases per-day grade counts, and a second signed-in device sees the same history after manual sync.

## [0.7.2] - 2026-05-12

### Changed

- Favourite Pokémon theme now syncs across devices - it's stored alongside other settings and rides the same sync flow. Existing local-only themes migrate automatically on first load after the update.

## [0.7.1] - 2026-05-12

### Changed

- Cloud sync now stores FSRS state directly (`stability`, `difficulty`, `reps`, `lapses`, `fsrs_state`) instead of legacy SM-2 fields. Existing cloud rows backfill automatically on the migration.

## [0.7.0] - 2026-05-12

### Changed

- Scheduler now uses FSRS via `ts-fsrs` instead of SM-2. Existing localStorage progress migrates automatically on first load - repetitions / interval / easeFactor become FSRS stability / difficulty / reps / lapses fields, keeping due dates and first-seen timestamps intact.

## [0.6.18] - 2026-05-12

### Added

- Streak and per-user settings now sync to Supabase. Hitting Sync uploads local streak days and settings, and pulls cloud values down so a logout/login cycle no longer loses progress.

## [0.6.17] - 2026-05-12

### Fixed

- Manual Sync now pulls cloud rows before pushing local state. A stale or emptied local session can no longer overwrite real cloud progress through the upsert path.

## [0.6.16] - 2026-05-12

### Security

- Added a Postgres trigger on `card_reviews` that rejects sync writes which would un-review or un-see a card, or move a card's `last_review` date backward. Protects cloud progress from being clobbered by a buggy client.

## [0.6.15] - 2026-05-12

### Added

- Add Vercel Analytics and Speed Insights to track page views, visitor metrics, and Core Web Vitals in production deployments.

## [0.6.14] - 2026-05-12

### Fixed

- Remove leftover `app/favicon.ico` from `create-next-app` so the browser tab shows the custom Pokéball icon from `app/icon.tsx` instead of the Next.js starter favicon.

## [0.6.13] - 2026-05-12

### Added

- Added a Screenshots section to the README with images of the practice, Pokédex grid, and Stats pages.

## [0.6.12] - 2026-05-12

### Added

- Plan staleness gate: `/go` now refuses to implement when `origin/main` has moved into planned files since the plan was written. A new `/replan` command re-runs planning against the current tree.

## [0.6.11] - 2026-05-12

### Fixed

- Settings: mastered-Pokémon theme picker now correctly re-skins the app nav; the section is hidden until at least one Pokémon is mastered, locked options no longer appear, and the section heading now reads "App Theme" instead of "Favourite Pokémon".

## [0.6.10] - 2026-05-12

### Fixed

- Pokédex type filter now uses AND/intersection when multiple types are selected - picking Fire + Flying returns only dual Fire/Flying Pokémon, not every Fire-type and every Flying-type.

## [0.6.9] - 2026-05-12

### Added

- Added "Play cry on reveal" setting. When enabled, plays the Pokémon's cry audio once on card reveal for name and evolution cards. Reverse cards are not affected.

## [0.6.8] - 2026-05-12

### Added

- Playwright E2E smoke tests running against Vercel preview deployments.

## [0.6.7] - 2026-05-12

### Added

- Added Anki-style learning affordances: per-button interval previews showing how soon each grade would reschedule the card, a live New/Learning/Review counter row updated on every grade, and a 20-minute learn-ahead that eliminates "wait N minutes" screens during active sessions.

## [0.6.6] - 2026-05-12

### Added

- Seed script now captures Pokémon cry URLs (`cryUrl: string | null`) and self-hosts `.ogg` files under `public/cries/` - used by the play-cry-on-reveal feature (#245).

## [0.6.5] - 2026-05-12

### Fixed

- Vercel ignore-build script no longer rebuilds on `chore(release):` commits or workflow-only pushes.

## [0.6.4] - 2026-05-12

### Fixed

- `/fix` cycle no longer hits `--max-turns` before posting `auto-review:2`: the CI-wait polling loop now runs as a single Bash invocation instead of one agent turn per iteration, and `--max-turns` raised from 80 to 120 for headroom on large punch lists.

## [0.6.3] - 2026-05-12

### Fixed

- CI agents are prevented from invoking slash-command skills (e.g. `fewer-permission-prompts`) when a permission denial fires; `--disable-slash-commands` and `--disallowed-tools Skill` are now passed to all 12 `claude-code-action@v1` invocations across 10 workflow files.

## [0.6.2] - 2026-05-12

### Fixed

- Fixed `pr-check-monitor.yml` failing at workflow-file load time due to a YAML block-scalar indentation error in the heredoc body; the workflow now runs on its 15-minute schedule as intended.

## [0.6.1] - 2026-05-12

### Fixed

- Restore patch-by-default release bumps under the fragment-based workflow; PR 234 inadvertently reverted PR 230 by treating `added/changed/removed/deprecated` fragments as minor bumps. Minor is now opt-in only via a `kind: minor-bump` fragment.

## [0.6.0] - 2026-05-12

### Changed

- **Changelog now uses fragment files** - contributors drop a file under `changelog.d/unreleased/` instead of editing `CHANGELOG.md` directly, eliminating merge conflicts when multiple PRs land in parallel. See `changelog.d/README.md` for the format.

## [0.5.2] - 2026-05-12

### Changed

- **Sprites are now self-hosted** - all 1025 Pokémon sprites are served as static assets from the same Vercel deployment (`/sprites/pokemon/{id}.png`) instead of being fetched from `raw.githubusercontent.com` at runtime. No sprite requests leave our infrastructure.

## [0.5.1] - 2026-05-12

### Changed

- Pre-v1 release bump default changed from minor (on Added/Changed/Removed/Deprecated) to patch. Minor bump is now opt-in via a `kind: minor-bump` fragment in `changelog.d/unreleased/` (previously `> bump: minor` in `[Unreleased]`).

## [0.5.0] - 2026-05-12

### Added

- **Digest proposals can now be filed as issues** - `auto-codequality-suggest` and `auto-app-suggest` digest issues now include a `- [ ] File this as an issue` checkbox on each proposal; checking one triggers the new `auto-digest-fanout.yml` workflow, which creates a child issue carrying the correct priority label, `area:app`, and a backlink to the digest. Closes #221.

## [0.4.0] - 2026-05-12

### Changed

- **Auto-labelling removed** - `auto-label.yml` (which classified issues and PRs via Claude) has been deleted. Labels on new issues and PRs are applied manually or by the workflow that creates them (e.g. the weekly digest workflows already apply all three label dimensions at creation). This reduces steady-state workflow dispatch volume. Closes #225.

### Added

- **PR dispatch monitor** - a new `pr-check-monitor.yml` workflow runs every 15 minutes and detects PRs where the CI `test` check was never dispatched (a symptom of GitHub's push/pull_request event throttle). When it finds a stuck PR, it posts a `<!-- pr-check-monitor:{sha} -->` comment with step-by-step recovery instructions. The workflow uses a schedule trigger (independent of webhook dispatch) so it fires even during a throttle window. Closes #225.

## [0.3.0] - 2026-05-12

### Changed

- **Weekly digest split in two**: `auto-app-suggest.yml` renamed to
  `auto-codequality-suggest.yml` (Wednesday 09:00 UTC, title prefix
  "Weekly code-quality review"), and a new `auto-app-suggest.yml` added
  (Thursday 09:00 UTC) that surfaces user-facing feature ideas from open
  enhancement issues, thin app surfaces, README gaps, CHANGELOG themes, and
  the latest workflow digest. Closes #220.

## [0.2.0] - 2026-05-12

### Added

- **Copyright footer** - a "© [year] Frazzled Productions" notice now appears at the bottom of every page.

### Changed

- **Releases now cut automatically on every merge to `main`.** A new `auto-release.yml` workflow promotes `[Unreleased]` in `CHANGELOG.md`, bumps `package.json`, commits as `chore(release): vX.Y.Z [skip ci]`, tags, pushes, and creates a matching GitHub Release. Pre-v1 SemVer rule: any `### Added`/`### Changed`/`### Removed`/`### Deprecated` entry triggers a minor bump (e.g. 0.1.0 → 0.2.0); only `### Fixed`/`### Security` entries trigger a patch bump. An empty `[Unreleased]` no-ops the workflow. The first run also backfills the missing `v0.1.0` tag and Release at the commit where v0.1.0 was originally cut. Closes #200.

### Fixed

- **CI: `label-pr` job in `auto-label.yml` no longer fails on every fresh PR** - the job was missing an `actions/checkout` step before the Claude action, causing `git fetch` to exit with code 128. Mirrors the checkout step already present in the sibling `label` job. Closes #215.
- **CI: `auto-backlog-groom.yml` no longer crashes on first `gh` call** - the workflow was missing an `actions/checkout@v6` step, causing `gh` to fail with `fatal: not a git repository` before any issue data could be fetched. Closes #216.
- **Sync: storage-full condition no longer silently loses a day's progress** - three interacting bugs caused a full review session to vanish when localStorage ran out of space: (1) name-card payloads were serialized with large seed-only arrays (`flavorTexts`, `evolutionChain`) inflating the session to ~2.5 MB on mobile browsers; (2) `pullAndMerge` ignored `saveSession` failures and dispatched a stale `StorageEvent`; (3) the manual sync button reported "all synced" even when the local write failed. The fix strips the large arrays from all card types before serialization (they are re-injected from the seed on every mount), propagates write failures out of `pullAndMerge`, and surfaces a storage-full error message on the manual sync button instead of a false success. Closes #208.

## [0.1.0] - 2026-05-11

### Fixed

- **Practice: grade buttons stay on the revealed card when a learning card becomes due** - clicking Reveal then having a background learning-card timer fire could silently switch the displayed card before you submitted a grade. The grade buttons now remain locked to the card you revealed until you press a grade button. Closes #196.
- **Practice: storage full warning banner** - when localStorage runs out of space, the practice view now shows a dismissible amber banner reading "Progress saving is disabled - storage is full." The banner clears automatically once saving succeeds again (e.g. after freeing space) and can also be manually dismissed. Previously this was a silent failure with only a console warning. Closes #175.

### Changed

- **Reverse cards now use a multiple-choice sprite picker** - instead of showing a name with a hidden sprite and asking you to self-grade, reverse cards now present the Pokémon's name at the top and four sprite tiles below. Tap the correct sprite to grade `Good`; tapping the wrong one grades `Again` and briefly highlights the correct tile before advancing. No reveal step, no manual grading buttons. Closes #185.

### Added

- **Settings: app version displayed** - a new "About" section on the Settings page shows the current app version (e.g. `v0.1.0`). The version is read from `package.json` at build time via `NEXT_PUBLIC_APP_VERSION` and updates automatically on each deploy. Closes #201.

- **Sync: auto-pull on tab focus** - when you return to a signed-in tab that has been in the background for ≥ 30 seconds, the app silently pulls your latest cloud progress and merges it into your local session. Stats and Pokédex pages re-render immediately without a manual sync or page reload. The practice session (`/`) is excluded to avoid interrupting an active review. Closes #95.

### Fixed

- **Practice: graded card no longer reappears after mobile tab reload** - on mobile (especially Safari iOS), backgrounding the browser tab causes the OS to evict the page and trigger a full reload on return. If a card was mid-learning-step when the tab was evicted and the persisted state was missing `stepStartedAt` (a migration gap from an earlier schema), the queue builder treated the card as immediately due on every reload, re-showing it before the step timer had elapsed. The fix gives such cards a fresh step window on reload (60 s for new cards, 10 min for lapsed cards) so the correct countdown is shown instead. The persistence migration now also writes a concrete `stepStartedAt` timestamp for any in-learning card missing the field, preventing the same race on subsequent loads. Closes #186.

- **Sync: mobile reviews now survive page hide** - the session-end sync push previously used the Supabase JS client's plain `fetch`, which browsers terminate on page discard/OS suspend. The unload path now uses `navigator.sendBeacon` pointing to a new `/api/sync` Route Handler, which browsers guarantee to deliver even when a tab is being closed or the OS suspends the app. Reviewed cards on mobile now reliably appear on desktop after locking the screen. Closes #93.

- **Sync status shows accurate card count instead of generic failure** - when a tab closes before the debounce on the per-grade sync path fires, the unload safety-net now reports exactly how many cards failed (e.g. "1 card may be out of sync" or "3 cards may be out of sync") rather than the generic "Sync failed" banner. The generic banner is retained for full-session manual sync failures. Successful manual sync clears the straggler count. Closes #134.

- **Evolution cards: reveal sprite now matches question size** - the evolution sprite shown after tapping Reveal was rendered at 96 px while the question-side pre-evolution sprite was 320 px. Single-evolution cards now show the revealed evolution at 320 px, matching the question side. Branching evolutions (e.g. Eevee) continue to render at 96 px per sprite so the row fits the card area.

- **Evolution cards now show a fact on reveal** - tapping Reveal on an evolution card now displays a fact about the revealed evolution (type, height, Pokédex entry, etc.), matching the behaviour of name and reverse cards. For branching evolutions (multiple targets revealed simultaneously) no fact is shown, since a single fact cannot represent multiple Pokémon at once. Closes #163.

### Added

- **Superuser mode** - a maintainer-only escape hatch that bypasses all mastery gates for UI purposes. Activate via `localStorage.setItem('poke-memory:superuser', 'true')` in DevTools, or by typing `super` anywhere on the page when not focused in a text field (the same sequence toggles it off). On mobile, tap the "poke-memory" nav title 7 times within 2 seconds to toggle (works on iOS Safari and Android Chrome without DevTools). In superuser mode: all Pokémon tiles in Settings are interactive, the Pokédex grid shows every cell as mastered, and Pokédex detail pages reveal full stats and evolution chains regardless of progress. The flag persists in `localStorage` until explicitly cleared. No effect on review state, SRS scheduling, or stats. Closes #170, #177.

### Fixed

- **Reverse cards no longer crash the practice page** - enabling reverse cards with a large Pokédex (~1025 species) could push the serialised session to ~4.5 MB, triggering a `QuotaExceededError` on `localStorage.setItem`. The error propagated out of React's mount effect and Next.js rendered "this page could not load". The fix strips `flavorTexts` and `evolutionChain` from reverse cards before writing to localStorage (these fields are re-injected from the seed on every mount) and wraps the write in a try/catch so a quota error is logged and swallowed rather than crashing the page. Closes #171.

### Added

- **Weekly app codebase digest** - a new `auto-app-suggest.yml` workflow runs every Wednesday at 09:00 UTC and scans recently-changed app source files (`app/**`, `components/**`, `lib/**`, `db/**`) for tech debt, missing tests, dead code, and accessibility gaps. It files at most one digest issue per ISO week with up to five curated items, each backed by file paths and a concrete evidence snippet. Nothing is filed when nothing crosses the signal threshold. Closes #145.

- **Friendly error screen** - render-phase errors in any page now show a "Something went wrong" card with a "Try again" button instead of Next.js's raw crash screen. Closes #172.

- **Favourite Pokémon colour theme** - once you master a Pokémon from a curated list of 11 (Charizard, Pikachu, Gengar, Eevee, Snorlax, Mewtwo, Umbreon, Gardevoir, Garchomp, Lucario, and Drampa), you can elect it as your favourite on the Settings page. Electing a favourite re-skins the entire app with that Pokémon's colour palette. The theme is applied instantly with no flash on page reload. Your favourite's sprite also appears beside the logo in the navbar. Removing the favourite or resetting progress reverts to the default palette. The theme syncs across tabs via the `storage` event. Closes #164.

- **Manual sync button on Stats page** - signed-in users now see a "Sync now" button alongside the last-synced timestamp. Clicking pushes local progress to the cloud and pulls the latest cloud state, then merges it into localStorage. The button shows a spinner while syncing, turns green on success (auto-resets after 3 seconds), and surfaces errors in red so users can retry. Disabled while a sync is in flight to prevent double-clicks. Closes #98.

- **`supabase-expert` sub-agent** - a new read-only sub-agent covering Supabase Auth (GitHub OAuth, `@supabase/ssr` for Next.js 16 App Router), Postgres + RLS policy authoring, SM-2 schema design, the locked sync model, and privacy constraints. Invoke before writing any Supabase integration code, analogous to `next16-expert` for Next.js questions. Closes #143.

- **Card-type enable/disable toggles in Settings** - Name cards and Evolution cards each have a toggle on the Settings page. Disabling a type excludes it from the review queue (both new and review), de-emphasises its daily-cap inputs, and resets its SM-2 progress when re-enabled. At least one card type must remain enabled at all times. The Stats page shows a "(disabled)" annotation on the Mastery distribution section when name cards are off. Existing sessions without the new fields default to both types enabled.

### Fixed

- **`/go` and `/continue` now invoke Claude on issues again** - the same broken "Wire App token into git credential for push" step that was previously removed from `auto-pr.yml` was still present in both `auto-issue.yml` jobs (implement and continue). It caused `claude-code-action`'s internal `git fetch origin main --depth=1` to fail with dual-auth (URL-embedded Basic + global Bearer header), so `/go` runs halted ~30s in without ever invoking Claude. The Wire step has been removed from both jobs. CI continues to fire on subprocess pushes via the action's URL-embedding mechanism, matching the auto-pr.yml fix.

- **`/fix` command now invokes Claude on PRs again** - `auto-pr.yml`'s "Wire App token into git credential for push" step (added in the CI-firing fix below) wrote a global `http.https://github.com/.extraheader` with `Authorization: Bearer ${APP_TOKEN}`. `claude-code-action` already embeds the App token in the remote URL itself, so the global Bearer header was layered on top of URL-embedded Basic auth - GitHub rejected the dual-auth request, and `claude-code-action`'s internal `git fetch origin main --depth=1` failed before Claude was ever invoked. The Wire step has been removed from `auto-pr.yml`. CI still fires on `/fix`-cycle commits because the App token now reaches subprocess pushes via the action's own URL-embedding mechanism, not via a global credential.

- **Reverse-card backup import now works** - backups containing reviewed reverse cards would always fail re-import with "This file isn't a valid poke-memory backup." because reverse-card IDs (2 000 001+) were not included in the allowed-ID set. They are now.

- **Stats page no longer silently drops reverse cards** - the Stats page was calling `hydrateSession` before reading settings, so reverse cards were always filtered out regardless of the user's preference. Settings are now read first and forwarded to `hydrateSession`.

- **Disabling reverse cards now asks for confirmation** - toggling "Reverse cards" off in Settings previously discarded all reverse-card SM-2 history silently on the next page load. A browser confirmation dialog now warns that the action is irreversible before the toggle is saved.

- **Practice session reloads when settings change in another tab** - the `reverseEnabled` flag and daily limits were read once at mount and never refreshed. A `storage` event listener now triggers a page reload when the settings key changes in another tab, keeping both tabs consistent.

- **Screen readers no longer hear the answer before guessing on reverse cards** - `aria-live="polite"` was on the container that includes the Pokémon's name (the prompt the user is meant to guess). It has been moved to the fact sub-block that only appears after reveal, so only the post-reveal content is announced automatically.

- **CI now runs on `/fix`-cycle commits** - `actions/checkout` writes the App installation token to the repo-local `.git/config`, but `claude-code-action` spawns git subprocesses outside that scope, causing them to fall back to the ambient `GITHUB_TOKEN`. GitHub suppresses `pull_request: synchronize` events from `GITHUB_TOKEN`-backed pushes, so `ci.yml` never fired on `/fix`-cycle commits, leaving PRs with no `test` check on the new head SHA. Setting the App token as a global git credential (`http.https://github.com/.extraheader`) before the action step covers all subprocess trees and ensures pushes authenticate as `poke-memory-bot`. Applies to `auto-pr.yml` (fix cycles) and both `auto-issue.yml` jobs (implement and continue). Closes [#121](https://github.com/fraserbrookhouse/poke-memory/issues/121).

- **Auto-fix loop reaches Claude** - follow-up to the entry below: `auto-pr.yml` now passes `allowed_bots: poke-memory-bot` to `claude-code-action`, so bot-posted `/fix` comments from `auto-review.yml`'s autofix step actually invoke Claude. The previous fix opened the workflow's job-level `if:` gate to bot users, but the action has a separate internal allowlist that defaults to ignoring bots - without it, the job ran, posted its initial status comment, and exited reporting "No commits pushed and no auto-review posted."

- **Auto-fix loop now actually triggers `auto-pr.yml`** - the bot-posted `/fix` comment now passes `auto-pr.yml`'s job gate (previously the gate required `OWNER`/`MEMBER`/`COLLABORATOR` but GitHub App comments carry neither; `poke-memory-bot` is now explicitly allowed through). The auto-fix comment uses a cycle-specific `<!-- auto-review-autofix:N -->` marker so idempotent re-runs skip duplicate posts. The trigger threshold is tightened to `count < 2` (was `< 3`) to avoid posting an autofix that would immediately hit the cycle cap. Both verdict-reading steps in `auto-review.yml` now retry up to three times with a 2 s delay to handle GitHub API eventual consistency. Fix-cycle approval verdicts now include `@fraserbrookhouse` (matching `auto-review.yml`), ensuring the maintainer receives a notification on approval from any review cycle.

- **Auto-review comment headings and cross-references** - auto-review comments no longer use `#N` tokens in their headings or prose, which GitHub was auto-linking to unrelated issues/PRs. Headings now read `## Auto-review N` (no `#`), and prose references to prior reviews use a markdown link to the prior comment's URL. Closes [#88](https://github.com/fraserbrookhouse/poke-memory/issues/88).

### Changed

- **Auto-review now self-triggers `/fix`** - when `auto-review.yml` posts a `Needs fixes` verdict, it automatically posts a `/fix` comment on the PR (gated at the existing 3-cycle cap), so the fix loop starts without manual intervention. LGTM verdict comments now @-mention `@fraserbrookhouse` so the maintainer receives a GitHub notification when a PR is approved. Closes [#137](https://github.com/fraserbrookhouse/poke-memory/issues/137).

- **PWA `start_url` now includes `?source=pwa`** - the web app manifest's `start_url` is `/?source=pwa` instead of `/`. This lets future analytics tooling distinguish standalone PWA launches from ordinary browser visits without any code change at that time. No runtime behavior changes today. Closes [#8](https://github.com/fraserbrookhouse/poke-memory/issues/8).

### Added

- **Richer Pokémon facts** - height and weight facts now include a familiar-object comparison (e.g. "0.7 m - roughly knee-height on an adult", "6.9 kg - about as heavy as a small bowling ball"). Base happiness and base experience are shown as descriptive tier labels ("Bonds with trainers easily", "Very low XP yield") instead of raw numbers. Catch difficulty no longer shows the raw catch-rate value in parentheses. Closes [#82](https://github.com/fraserbrookhouse/poke-memory/issues/82).

- **Reverse-direction card type** - a new card mode where the Pokémon's name is shown as the prompt and you must identify the sprite on reveal. Each species gets an independent reverse card scheduled separately by SM-2. Disabled by default; enable in Settings under "Reverse cards". Disabling and re-enabling resets reverse-card review history. Closes [#56](https://github.com/fraserbrookhouse/poke-memory/issues/56).

- **Pokédex progressive disclosure** - Pokémon in the Pokédex are now revealed progressively as you learn them. Unlearned Pokémon appear as a solid-black silhouette with only the Pokédex number visible. Pokémon you have started reviewing appear greyscale with their name and type shown. Mastered Pokémon (at least 3 consecutive reviews with a projected interval of 21+ days) show their full-colour sprite, name, types, flavour text, base stats, and evolution chain. The detail page applies the same three-tier gating so navigating directly to `/pokedex/[id]` also respects your progress. Closes [#22](https://github.com/fraserbrookhouse/poke-memory/issues/22).
- **Per-grade cloud sync for signed-in users** - review grades are now pushed to Supabase immediately after each grade (debounced 200 ms to coalesce rapid re-grades after Reveal), instead of only on page unload. A single-row upsert fires per card, so a typical 100-review session generates ≤ 100 network calls rather than one 1482-row batch. The unload-time push is retained as a safety net covering any grades that failed the per-grade path. Closes [#94](https://github.com/fraserbrookhouse/poke-memory/issues/94).

- **Last-synced timestamp on Stats page** - signed-in users see a small "Last synced: HH:MM" line below the Stats page heading, updated after every successful push to the cloud. Shows "Sync failed at HH:MM - Push returned an error - will retry next session." when the most recent push failed, and "Not synced yet." before any push has occurred. Timestamp is stored in `poke-memory:sync-status:v1` in localStorage. Closes [#97](https://github.com/fraserbrookhouse/poke-memory/issues/97).

- **Pokédex search and filters** - a sticky filter bar at the top of the Pokédex page lets you find Pokémon by name (debounced search input with a clear button), filter by type using 18 multi-select type chips (OR logic), and jump to a single generation with mutually exclusive generation pills (Gen I–IX plus All). Filters are reflected in URL search params (`?q=`, `?type=`, `?gen=`) so they survive page refresh and are shareable. An empty-state message appears when no Pokémon match, with a "Clear filters" link. Closes [#54](https://github.com/fraserbrookhouse/poke-memory/issues/54).

- **`WORKFLOW.md`** - a new process-map document covering the sub-agent roster, orchestration playbook, all GitHub Actions workflows (`auto-issue`, `auto-pr`, `auto-review`, `auto-retro`, `auto-status`, `auto-label`, `ci`, `issue-overlap-scan`, `vercel-failure-autofix`), issue lifecycle state machine, build gates, graceful-exit / WIP salvage, scope-warning / `/split` rules, and retrospectives. `AGENTS.md`'s "Backlog / process" section is trimmed to agent-action rules only, with a pointer to the new doc. Closes [#101](https://github.com/fraserbrookhouse/poke-memory/issues/101).

- **Backup export and import** - a new "Backup" section on the Settings page lets you download your card progress and settings as a JSON file, and restore from a previously exported backup. Invalid files are rejected with an inline error without touching localStorage; valid imports require explicit confirmation before overwriting current progress. Closes [#57](https://github.com/fraserbrookhouse/poke-memory/issues/57).

- **Reset all progress** - a "Danger zone" section at the bottom of Settings lets you erase all your review history with a typed-confirmation dialog (you must type `RESET` to proceed). For signed-in users, cloud data in Supabase is deleted too. Closes [#58](https://github.com/fraserbrookhouse/poke-memory/issues/58).

- **Per-session and all-time grade breakdown** - a "This session" bar appears on the Practice page while you review, showing a live count of Again / Hard / Good / Easy grades (resets on navigation, as labelled). The Stats page now shows an "All-time grade breakdown" bar with cumulative totals drawn from a new `poke-memory:grade-log:v1` localStorage log. Existing sessions have no log entries; counts start accumulating from the first grade after this update. Closes [#5](https://github.com/fraserbrookhouse/poke-memory/issues/5).

- **Component test infrastructure and pre-PR test gate** - `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, and `jsdom` are now installed. Vitest is configured with two projects: `node` (existing scheduler and session tests, no DOM overhead) and `jsdom` (component tests). A `ReviewSession` reveal-flow test covers the unrevealed → revealed → graded lifecycle and would catch regressions like the one from #47. The pre-PR build gate in `auto-issue.yml` now runs `npm test` as a third step after `typecheck` and `build`. Closes [#48](https://github.com/fraserbrookhouse/poke-memory/issues/48).

- **Dependabot enabled** - weekly automated PRs for npm dependencies (grouped: Next.js, React, Tailwind, Vitest + Testing Library) and GitHub Actions. Closes [#59](https://github.com/fraserbrookhouse/poke-memory/issues/59).

- **Auto-label workflow** - newly-opened GitHub issues now receive `priority`, `type`, and `area` labels automatically via Claude classification (`auto-label.yml`), so issues filed from mobile land on the project board without manual triage.

- **Multi-device sync** -- optional GitHub sign-in syncs your review history across devices via Supabase. Guest mode is fully intact -- signing in is opt-in and signing out leaves local progress untouched. If you sign in on a device that already has progress alongside existing cloud data, a conflict picker lets you choose which side to keep. Session state is pushed to Supabase at the end of each session (visibilitychange / pagehide). Closes #9.

- **Evolution card type** - a second question format is now mixed into the review session: "What does X evolve into?" Using the same SM-2 spaced-repetition algorithm but with **per-type daily budgets** - name cards keep their existing 10 new / 100 review caps, evolution cards get a separate 5 new / 50 review default. Both are individually configurable on the Settings page (now grouped under "Name cards" and "Evolution cards" sections). Evolution cards interleave with name cards within each session; the per-type counters mean burning your evolution budget never blocks new name cards (and vice versa). Branching evolutions (Eevee → 8 forms) show all valid answers on reveal. Single-stage Pokémon (legendaries, Ditto, Lapras, etc.) produce no evolution card. Existing sessions migrate automatically - the ~457 new cards are appended with fresh SM-2 state on first load after the update; existing custom limit settings are preserved as the new name-card limits, with evolution defaults filled in. Closes #3.

### Deployment

- **Vercel build gating** - preview deploys are now skipped when a push only touches docs, workflows, or other non-app files (e.g. `*.md`, `.github/**`, `.claude/**`). A `vercel.json` `ignoreCommand` script checks `git diff` against the previous deployment SHA and exits 0 (skip) when none of `app/`, `components/`, `lib/`, `db/`, `public/`, or root config/dependency files changed. Dependabot PRs touching `package.json`/`package-lock.json` still trigger a full build. Closes [#114](https://github.com/fraserbrookhouse/poke-memory/issues/114).

- **Live at [pokememory.com](https://pokememory.com)** - hosted on Vercel, auto-deploys on every push to `main`.

### Fixed

- **Sign in / Sign out now work correctly** - clicking Sign in or Sign out was a no-op due to Server Actions being invoked outside `startTransition`. Both buttons now wrap their action in `startTransition`, which lets the Next.js client router process the redirect response. Buttons are disabled and show "Signing in…" / "Signing out…" while the action is in flight. Closes [#89](https://github.com/fraserbrookhouse/poke-memory/issues/89).

- **Learning-step countdown now survives page navigation** - the “Next card in X seconds” timer previously reset to the full step duration (1m or 10m) every time you left and returned to the practice page. It now persists a `stepStartedAt` timestamp on each card, so on remount the countdown correctly resumes from where it left off. Closes [#20](https://github.com/fraserbrookhouse/poke-memory/issues/20).

### Added

- **Daily streak counter** - the home page now shows a "N days streak" badge above the practice session, and the stats page has a Current streak card. A streak counts consecutive days you reviewed at least one card; missing today doesn't break the streak as long as you reviewed yesterday (grace window). Reviewed dates are persisted to `localStorage` independently from session state. Closes [#41](https://github.com/fraserbrookhouse/poke-memory/issues/41) and [#42](https://github.com/fraserbrookhouse/poke-memory/issues/42).

- **Pokémon facts on card flip** - when you hit Reveal on a review card, a randomly-selected fact about that Pokémon appears below the name alongside the grading buttons. Facts cover height, weight, type, genus (e.g. "Seed Pokémon"), generation, catch difficulty, base happiness, growth rate, habitat, gender ratio, base experience, strongest stat, and Pokédex flavour text entries. A new random fact is picked on every flip, so repeated "Again" cards show fresh information. The same facts are accessible on the Pokédex detail page in a new Facts panel. Closes [#11](https://github.com/fraserbrookhouse/poke-memory/issues/11).

- **Pokédex detail page** (`/pokedex/[id]`) - clicking any cell on the Pokédex grid now navigates to a dedicated detail page for that Pokémon. Shows the official-artwork sprite, National Déx number, type badge(s) with colour coding, a six-stat bar chart (HP / Attack / Defense / Sp. Atk / Sp. Def / Speed), a flavour-text blurb, and the full evolution chain as clickable sprite thumbnails. All 1025 species are covered, including Eevee’s 8-branch chain. Types, stats, flavour text, and evolution data are baked into `lib/pokemon/generated.json` at build time - no runtime API calls. Closes [#4](https://github.com/fraserbrookhouse/poke-memory/issues/4).

- **Settings page** (`/settings`) - configure mastery threshold (default 3), new cards per day (default 10, hard cap 1–50), and reviews per day (default 100, soft cap 1–500). Changes take effect on the next session. Stats page now reads the mastery threshold from settings rather than a hardcoded constant. Closes [#2](https://github.com/fraserbrookhouse/poke-memory/issues/2).

- **Anki-style learning steps** - new cards now cycle through `1m / 10m` learning steps within the same session before graduating to a 1-day interval; lapsed cards re-enter a single `10m` relearning step before resuming review scheduling. Same 4-button grading UX (Again / Hard / Good / Easy). When only future-due learning cards remain, the session shows a live countdown until the next card is ready. Closes [#1](https://github.com/fraserbrookhouse/poke-memory/issues/1).
- **Android PWA installability** - the web app manifest now includes a 192×192 icon with separate `"any"` and `"maskable"` purpose entries, satisfying Chrome for Android's PWA install criteria. The icon uses the same Pokédex-lens design as the iOS touch icon, scaled to 192×192. Closes [#7](https://github.com/fraserbrookhouse/poke-memory/issues/7).
- **PWA / iPhone home-screen support** - Add to Home Screen on iOS Safari now opens the app in standalone mode (no Safari chrome) with a Pokédex-themed icon. Adds `app/manifest.ts` (`display: "standalone"`), a 180×180 apple-touch-icon and a 32×32 favicon (both programmatically generated via `ImageResponse`), and the iOS-specific `appleWebApp` metadata + `viewport` theme-colour configuration.
- **Stats page** (`/stats`) - five derived stats from existing card state: mastery distribution (locked / learning / mastered as a stacked bar), total introduced with progress bar, due-today/tomorrow forecast, per-generation breakdown across gens I–IX, and a struggling-cards list (bottom 10 by ease factor). No charting library - hand-rolled bars.
- **Pokédex-fill page** (`/pokedex`) - 1025-cell grid grouped by generation. Locked cells silhouette the sprite and hide the name (preserving the surprise of unlearned Pokémon); learning and mastered cells reveal them with distinct visual treatments.
- **Top navigation** - links to Practice, Stats, and Pokédex on every page; active route highlighted.
- **Daily limits** - 10 new cards and 100 reviews per day by default. New is a hard wall (exceeding it inflates tomorrow's queue); reviews are a soft wall with a "Keep reviewing?" override.
- **Two-queue card ordering** - review cards served before new cards, with a deterministic per-day shuffle within each queue (FNV-1a hash of `id + today`). Stable for the day, rotates daily.
- **Three end-state screens** - _All caught up_, _Daily review limit reached_ (with override), _New cards locked for today_ (hard wall).
- **Daily progress pill** showing _Today: X new · Y reviews_.
- **`firstSeen` field** on each card, set exactly once on the first-ever grade - closes a hole where lapsing your way through new cards bypassed the daily limit.
- **Hydrate-on-load** - when new seed entries are added (e.g. after a re-seed), they're appended to the saved session at default state without losing existing progress.
- **Full 1025-species seed** from PokéAPI via `npm run seed`. Writes `lib/pokemon/generated.json` (committed for zero-setup checkout).
- **First end-to-end review loop** - open app → see sprite → reveal name → grade → next card. SM-2 scheduling, `localStorage` persistence, accessibility-aware UI (semantic buttons, focus rings, screen-reader announcements).

### Changed

- **Persisted session shape** grew from `ReviewCard[]` to `{ cards, limits }` to support per-user limits. Existing saved sessions are silently migrated on load.
- **`Cache Components` enabled** in `next.config.ts` - the project commits to the modern Next.js 16 caching model end-to-end.

### Project conventions (internal)

- **`workflow-expert` sub-agent** - a new read-only sub-agent for reviewing `.github/workflows/**` and `.claude/agents/**` changes. Knows idempotency markers (`<!-- auto-plan -->`, `<!-- auto-review:N -->`, `<!-- auto-status -->`, etc.), WIP salvage flow, `/fix` cycle cap, fork-PR guard, and project-board transitions. Invoke before any non-trivial workflow change, analogous to `next16-expert` for Next.js changes. Closes #138.
- **8 custom Claude Code sub-agents** covering planning, research, coding, and review. Roster and orchestration playbook in [AGENTS.md](./AGENTS.md).
- **Conventions captured in AGENTS.md** as decisions are locked in: caching, page params, PokéAPI integration, spaced repetition, documentation, privacy.
- **`auto-retro.yml` workflow** - when an issue closes via a merged PR, posts a single retrospective comment on the closed issue focused on which sub-agents earned their keep on that change. One transferable lesson per change, so the sandbox practice compounds.

- **`/continue` resume** - commenting `/continue` on an issue with a halted auto-run picks up the paused orchestrator on the existing branch, rather than starting a fresh one with `/go`.
- **Planner scope warning + `/split`** - when a plan touches too many files or surfaces, the planner appends a scope warning and a suggested split. Commenting `/split` creates the proposed child issues as native GitHub sub-issues of the parent, inheriting its priority label.
- **Standalone `auto-review.yml`** - code-review now runs as its own workflow on `pull_request` open instead of as a final step inside `auto-issue.yml`'s implement job. Bot-opened PRs still get exactly one review on creation; manually-opened PRs (e.g. when an App-permissions block forces a manual push) can opt in by adding an `auto-review` label, restoring the `/fix` loop. Closes [#33](https://github.com/fraserbrookhouse/poke-memory/issues/33).

[Unreleased]: https://github.com/fraserbrookhouse/poke-memory/compare/v0.12.5...HEAD
[0.12.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.12.5
[0.12.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.12.4
[0.12.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.12.3
[0.12.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.12.2
[0.12.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.12.1
[0.12.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.12.0
[0.11.15]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.15
[0.11.14]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.14
[0.11.13]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.13
[0.11.12]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.12
[0.11.11]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.11
[0.11.10]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.10
[0.11.9]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.9
[0.11.8]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.8
[0.11.7]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.7
[0.11.6]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.6
[0.11.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.5
[0.11.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.4
[0.11.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.3
[0.11.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.2
[0.11.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.1
[0.11.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.11.0
[0.10.35]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.35
[0.10.34]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.34
[0.10.33]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.33
[0.10.32]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.32
[0.10.31]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.31
[0.10.30]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.30
[0.10.29]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.29
[0.10.28]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.28
[0.10.27]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.27
[0.10.26]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.26
[0.10.25]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.25
[0.10.24]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.24
[0.10.23]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.23
[0.10.22]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.22
[0.10.21]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.21
[0.10.20]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.20
[0.10.19]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.19
[0.10.18]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.18
[0.10.17]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.17
[0.10.16]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.16
[0.10.15]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.15
[0.10.14]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.14
[0.10.13]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.13
[0.10.12]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.12
[0.10.11]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.11
[0.10.10]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.10
[0.10.9]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.9
[0.10.8]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.8
[0.10.7]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.7
[0.10.6]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.6
[0.10.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.5
[0.10.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.4
[0.10.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.3
[0.10.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.2
[0.10.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.1
[0.10.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.10.0
[0.9.69]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.69
[0.9.68]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.68
[0.9.67]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.67
[0.9.66]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.66
[0.9.65]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.65
[0.9.64]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.64
[0.9.63]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.63
[0.9.62]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.62
[0.9.61]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.61
[0.9.60]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.60
[0.9.59]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.59
[0.9.58]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.58
[0.9.57]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.57
[0.9.56]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.56
[0.9.55]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.55
[0.9.54]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.54
[0.9.53]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.53
[0.9.52]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.52
[0.9.51]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.51
[0.9.50]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.50
[0.9.49]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.49
[0.9.48]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.48
[0.9.47]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.47
[0.9.46]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.46
[0.9.45]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.45
[0.9.44]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.44
[0.9.43]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.43
[0.9.42]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.42
[0.9.41]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.41
[0.9.40]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.40
[0.9.39]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.39
[0.9.38]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.38
[0.9.37]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.37
[0.9.36]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.36
[0.9.35]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.35
[0.9.34]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.34
[0.9.33]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.33
[0.9.32]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.32
[0.9.31]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.31
[0.9.30]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.30
[0.9.29]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.29
[0.9.28]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.28
[0.9.27]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.27
[0.9.26]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.26
[0.9.25]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.25
[0.9.24]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.24
[0.9.23]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.23
[0.9.22]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.22
[0.9.21]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.21
[0.9.20]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.20
[0.9.19]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.19
[0.9.18]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.18
[0.9.17]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.17
[0.9.16]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.16
[0.9.15]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.15
[0.9.14]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.14
[0.9.13]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.13
[0.9.12]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.12
[0.9.11]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.11
[0.9.10]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.10
[0.9.9]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.9
[0.9.8]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.8
[0.9.7]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.7
[0.9.6]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.6
[0.9.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.5
[0.9.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.4
[0.9.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.3
[0.9.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.2
[0.9.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.1
[0.9.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.9.0
[0.8.8]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.8
[0.8.7]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.7
[0.8.6]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.6
[0.8.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.5
[0.8.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.4
[0.8.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.3
[0.8.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.2
[0.8.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.1
[0.8.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.8.0
[0.7.21]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.21
[0.7.20]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.20
[0.7.19]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.19
[0.7.18]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.18
[0.7.17]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.17
[0.7.16]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.16
[0.7.15]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.15
[0.7.14]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.14
[0.7.13]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.13
[0.7.12]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.12
[0.7.11]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.11
[0.7.10]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.10
[0.7.9]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.9
[0.7.8]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.8
[0.7.7]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.7
[0.7.6]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.6
[0.7.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.5
[0.7.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.4
[0.7.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.3
[0.7.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.2
[0.7.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.1
[0.7.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.7.0
[0.6.18]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.18
[0.6.17]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.17
[0.6.16]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.16
[0.6.15]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.15
[0.6.14]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.14
[0.6.13]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.13
[0.6.12]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.12
[0.6.11]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.11
[0.6.10]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.10
[0.6.9]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.9
[0.6.8]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.8
[0.6.7]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.7
[0.6.6]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.6
[0.6.5]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.5
[0.6.4]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.4
[0.6.3]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.3
[0.6.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.2
[0.6.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.1
[0.6.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.6.0
[0.5.2]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.5.2
[0.5.1]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.5.1
[0.5.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.5.0
[0.4.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.4.0
[0.3.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.3.0
[0.2.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.2.0
[0.1.0]: https://github.com/fraserbrookhouse/poke-memory/releases/tag/v0.1.0
