## 1. Implementation

- [x] 1.1 Extract pure `reduceStorageQuota` reducer in `lib/review/useStorageQuota.ts`.
- [x] 1.2 Render `floatingNotices` inside `<FloatingOverlay position="top">` for `ReviewCardLayout` `variant === "countdown"`.
- [x] 1.3 Hoist `alertNotices` (`StorageQuotaBanner` and `GradeErrorBanner`) and `alertOverlay` in `ReviewSession.tsx` so countdown, summary end screen, Higher or Lower end view, and active card screens all render the dismissible banner inside the top floating overlay.

## 2. Verification

- [x] 2.1 Add red-before-green regression tests in `components/review/ReviewSession.test.tsx` (end summary + dismiss, Higher or Lower end view, countdown screen, `ja`/`zh-Hans`/`zh-Hant` locales) and `components/review/ReviewCardLayout.test.tsx`.
- [x] 2.2 Add 300-seed deterministic invariant tests in `lib/review/storageQuota.invariant.test.ts` and verify isolated local mutations are killed.
- [x] 2.3 Run `openspec validate fix-storage-full-last-card --strict`, `npm run lint`, `npm run typecheck`, `gitleaks`, Knip, `jscpd`, Vitest, and diff coverage (100%).
