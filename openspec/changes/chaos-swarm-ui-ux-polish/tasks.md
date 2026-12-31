## 1. Shell and Bottom Navigation Anchoring

- [x] 1.1 Switch mobile `body` height in `app/layout.tsx` to `h-[100svh] supports-[height:100dvh]:h-[100dvh]`, add `overflow-x: clip` and `--bottom-nav-height` token in `app/globals.css`, and mount `#floating-top-stack` and `#floating-bottom-stack` portal targets. Verified by `app/layout.test.tsx` and `e2e/chaos-layout-stability.spec.ts`.
- [x] 1.2 Anchor `BottomTabBar` and `BottomTabBarFallback` fixed to viewport `bottom-0` with `env(safe-area-inset-bottom)` padding, AX5-safe tab sizing, and `ResizeObserver` `--bottom-nav-height` sync (`0px` in hamburger mode). Verified by `components/BottomTabBar.test.tsx` and `e2e/chaos-layout-stability.spec.ts`.
- [x] 1.3 Reserve matching bottom clearance in `MobileNavPaddingWrapper` (keeping `min-h-0` on Practice and omitting `min-h-0` on scrollable routes so final elements scroll clear of `BottomTabBar`). Verified by `components/MobileNavPaddingWrapper.test.tsx` and `e2e/chaos-layout-stability.spec.ts`.

## 2. Non-Squashing Floating Overlays

- [x] 2.1 Create `components/ui/FloatingOverlay.tsx` with `FloatingOverlay` portal helper (`#floating-top-stack` / `#floating-bottom-stack` + in-place `fixed` fallback). Verified by `components/ui/FloatingOverlay.test.tsx`.
- [x] 2.2 Move Practice nudges, `StorageQuotaBanner`, `GradeErrorBanner`, MC learning banner, `MachineTranslationBanner` (root layout), `AccountSwitchErrorBanner`, and `AuthErrorBanner` into non-squashing top overlays, and portal `BadgeToast`, `ProtectionToast`, and `PwaInstallNudge` into `#floating-bottom-stack`. Verified by `components/badges/BadgeToast.test.tsx` and `e2e/chaos-layout-stability.spec.ts` bounding-box stability assertion.

## 3. Card Fit, AX5 Zero Overflow, Touch Targets, and Copy

- [x] 3.1 Prevent Practice card clipping on Mobile SE and AX5 and SpritePicker tile collapse in `ReviewCardLayout`, `PokemonCard`, `EvolutionCardLayout`, and `SpritePicker`. Verified by BEFORE/AFTER screenshots and `e2e/chaos-layout-stability.spec.ts`.
- [x] 3.2 Eliminate AX5 horizontal overflow across `ProfileStatusBar`, `StreakBadge`, `PokedexGrid`, `AccuracySparkline`, `TypeBreakdown`, `app/journey/page.tsx`, `app/settings/page.tsx`, `BulletText`, and `app/whats-new/page.tsx`. Verified by `e2e/chaos-layout-stability.spec.ts` across all 7 routes at `375px`, `390px`, and `390px AX5`.
- [x] 3.3 Raise interactive mobile touch targets to at least 44x44 px across `Nav`, `AuthButton`, `ScopeControl`, `CollapsibleSection`, `PokedexFiltered`, `OnboardingHint`, `PwaInstallNudge`, `DismissibleBanner`, `MachineTranslationBanner`, `AccuracySparkline`, and `TrainerCard`. Verified by chaos audit metrics and component tests.
- [x] 3.4 Rewrite six customer-facing message keys across `en`, `ja`, `zh-Hans`, `zh-Hant`, and regenerate `xx-pseudo.json` to remove internal developer/superuser jargon. Verified by `npm run lint:i18n`, `npm run lint:pseudo-locale`, and `components/pokedex/PokedexFilterBar.test.tsx`.

## 4. Verification and Gates

- [x] 4.1 Run full lint, typecheck, build, Vitest unit suites, Playwright regression tests (`chromium` + `mobile-safari`), `openspec validate`, and `gitleaks`. Verified by CLI exit code 0 across all gates.
