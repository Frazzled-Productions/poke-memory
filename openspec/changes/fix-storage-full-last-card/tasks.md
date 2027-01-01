## 1. Implementation

- [x] 1.1 Extract pure `reduceStorageQuota` reducer in `lib/review/useStorageQuota.ts`.
- [x] 1.2 Render `floatingNotices` inside `<FloatingOverlay position="top">` for `ReviewCardLayout` `variant === "countdown"`.
- [x] 1.3 Hoist `alertNotices` (`StorageQuotaBanner` and `GradeErrorBanner`) and `alertOverlay` in `ReviewSession.tsx` so countdown, summary end screen, Higher or Lower end view, and active card screens all render the dismissible banner inside the top floating overlay.

## 2. Verification

- [x] 2.1 Add red-before-green rendered visibility and dismissal tests in `components/review/ReviewSession.test.tsx` (end summary + dismiss, Higher or Lower end view + dismiss + back, countdown screen for `quota` and `unknown` + dismiss, `ja`/`zh-Hans`/`zh-Hant` locales, asserting portal placement inside `#floating-top-stack`) and `components/review/ReviewCardLayout.test.tsx`.
- [x] 2.2 Add 300-seed independent behavioral-oracle invariant tests in `lib/review/storageQuota.invariant.test.ts` and verify local mutations (removing the banner on game, summary, and countdown screens) are killed.
- [x] 2.3 Capture ordered live visual proof screenshots (countdown, summary, game, dismissal in light mode and dark + large text mode) and run `openspec validate fix-storage-full-last-card --strict`, `npm run lint`, `npm run typecheck`, `gitleaks`, Knip, `jscpd`, Vitest, and diff coverage (100%).
