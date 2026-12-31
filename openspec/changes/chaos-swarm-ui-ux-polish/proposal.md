## Why

A live multi-persona chaos audit of `main` (`fb15b997`) across mobile SE (`375x667`), standard mobile (`390x844`), AX5 large text (`390x844 @ 32px`), landscape (`667x375`), and desktop (`1440x900`) reproduced two owner-reported regressions and several layout, touch-target, and copy defects:

- The mobile bottom tab bar detached up to 195 px above the viewport bottom under AX5 scaling (and overran mobile browser chrome under `h-[100lvh]`), while its 5th tab clipped off the right edge.
- In-flow discovery nudges, `MachineTranslationBanner`, `AccountSwitchErrorBanner`, `AuthErrorBanner`, `StorageQuotaBanner`, `GradeErrorBanner`, and the one-time multiple-choice banner squashed the Practice flashcard from 359 px down to 55 px (or 0 px when stacked).
- Revealed cards on mobile SE (`375x667`) clipped inside `overflow-hidden`, and AX5 (`32px` root font) caused horizontal overflow across `/`, `/stats`, `/journey`, `/pokedex`, `/settings`, and `/whats-new` plus 8 px SpritePicker tiles.
- Multiple mobile buttons fell below 44x44 px, and six customer-facing strings leaked internal developer or superuser jargon (`pretend-all-mastered`, `Re-seed`, `current seed`, `Pre-fetch`).

## What Changes

- **Shell and bottom navigation (`app/layout.tsx`, `app/globals.css`, `components/BottomTabBar.tsx`, `components/MobileNavPaddingWrapper.tsx`):** switch mobile body height from `h-[100lvh]` to `h-[100svh] supports-[height:100dvh]:h-[100dvh]`; lock `BottomTabBar` and `BottomTabBarFallback` fixed to viewport `bottom-0` with `env(safe-area-inset-bottom)` padding and AX5-safe tab pill sizing; sync `--bottom-nav-height` via `ResizeObserver` (`0px` in hamburger mode); reserve matching bottom clearance in `MobileNavPaddingWrapper` (omitting `min-h-0` on scrollable routes so final elements clear the bar).
- **Non-squashing floating overlays (`components/ui/FloatingOverlay.tsx`, `app/layout.tsx`, `components/review/ReviewCardLayout.tsx`, `components/review/ReviewSession.tsx`, `components/i18n/MachineTranslationBanner.tsx`, `components/auth/AccountSwitchErrorBanner.tsx`, `app/page.tsx`, `components/badges/BadgeToast.tsx`, `components/review/ProtectionToast.tsx`, `components/onboarding/PwaInstallNudge.tsx`):** mount `#floating-top-stack` and `#floating-bottom-stack` portal targets with `pointer-events-none` passthrough so all transient notices, banners, Practice nudges, and bottom toasts float above content with zero layout shift and stack without colliding.
- **Practice fit, AX5 overflow, and 44 px touch targets:** cap sprite sizes against AX5 explosion, prevent `[data-card-region]` clipping and SpritePicker tile collapse, wrap status bars and card headers across Stats, Journey, Pokédex, Settings, and What's New, and raise interactive mobile touch targets to at least 44x44 px.
- **Customer-facing copy (`messages/{en,ja,zh-Hans,zh-Hant,xx-pseudo}.json`):** remove internal superuser/seed/pre-fetch jargon across all four locales and regenerate the pseudo-locale.

## Capabilities

### Modified Capabilities

- `review-session`: non-squashing floating overlays for Practice nudges, error/quota/auth/MT/MC banners, and bottom toasts; unclipped mobile SE and AX5 flashcard fit.
- `settings-onboarding-and-i18n`: viewport-anchored fixed mobile bottom tab bar with synced safe-area clearance, AX5 overflow prevention, 44 px touch targets, and customer-facing copy free of internal developer jargon.

## Also touches

- Review and quiz screens (home): yes, floating notices and unclipped card fit.
- Pokédex: yes, AX5-safe grid sprite cap, 44 px Filters button, and clean Closest-to-mastery info copy.
- Pasture: yes, fixed bottom nav clearance and AX5 status bar wrapping; no Pasture data change.
- Stats: yes, AX5 wrapping on `AccuracySparkline` and `TypeBreakdown`, 44 px mobile tabs and favourite link, clean empty-state copy.
- Journey: yes, AX5 responsive mastery grid and generation rows; no data change.
- Settings: yes, AX5 feedback row wrap, 44 px accordion buttons, bottom clearance above fixed nav, clean offline download copy.
- What's new: yes, `[overflow-wrap:anywhere]` on inline code spans and changelog lists so long tokens wrap cleanly at AX5.
- Guest mode (localStorage): no change, because no stored schema changes.
- Cloud sync and Supabase migrations (both projects): no change, because no persistence or database schema changes.
- Superuser mode and QA-seed scenarios: no change in flag behaviour; customer-facing sort tooltip no longer mentions superuser mode.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): yes, six strings polished across all four locales and `xx-pseudo.json` regenerated.
- Push notifications and the service worker (offline): no change.
- Sign-in: yes, `AuthButton` raised to 44 px and `AuthErrorBanner` floats without squashing Practice.
- Privacy notice and sub-processors: no change, because no data handling changes.
- Accessibility (keyboard, screen reader, reduced motion): yes, 44x44 px touch targets, AX5 large-text resilience, zero horizontal overflow, and `pointer-events-none` overlay passthrough.
- README screenshots: no change, because this is a Draft PR pending blind review before any baseline refresh.
- Changelog fragments and the release: one `fixed` fragment; patch bump.
- CI and GitHub Actions: no change.

## Out of scope

- Backend sync, D1 schema, authentication flows, and spaced-repetition scheduling algorithms.
- Visual regression baseline PNG regeneration (must run in the pinned Linux Playwright container).

## Owner decisions relied on

- 2026-12-31: owner chaos swarm audit brief prioritising bottom-nav viewport anchoring, non-squashing floating overlays, 44 px touch targets, AX5 resilience, crisp customer copy, and journey-ordered cross-screen continuity verification.

## Removes

- The `h-[100lvh]` mobile body height rule, in-flow rendering of Practice nudges and banners inside `ReviewCardLayout.topChrome`, and internal developer/superuser phrasing in six customer-visible message keys.

## Clarifications

- 2026-12-31: owner added `hostile-visual-qa/SKILL.md` cross-screen continuity verification and journey-ordered BEFORE/AFTER reporting for blind cross-model review.
