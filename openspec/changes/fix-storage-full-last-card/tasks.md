## 1. Implementation

- [x] 1.1 Extract pure `reduceStorageQuota` reducer in `lib/review/useStorageQuota.ts`.
- [x] 1.2 Render `floatingNotices` in reserved in-flow space at the top of `ReviewCardLayout` `variant === "countdown"`.
- [x] 1.3 Hoist `alertNotices` (`StorageQuotaBanner` and `GradeErrorBanner`) in `ReviewSession.tsx` so countdown, summary end screen, and Higher or Lower end view reserve in-flow space above the timer, summary, and game prompt, while active card screens keep using the top floating overlay.

## 2. Verification

- [x] 2.1 Add red-before-green rendered visibility, in-flow DOM order, and dismissal tests in `components/review/ReviewSession.test.tsx` (end summary + dismiss, Higher or Lower end view + dismiss + back, countdown screen for `quota` and `unknown` + dismiss, `ja`/`zh-Hans`/`zh-Hant` locales) and `components/review/ReviewCardLayout.test.tsx`.
- [x] 2.2 Add red-before-green Playwright bounding-box non-overlap tests in `e2e/storage-quota.spec.ts` covering countdown timer, end summary, and Higher or Lower game prompt across mobile (`375x667`), large text (`390x844 @ 32px`), and desktop (`1280x800`).
- [x] 2.3 Add 300-seed independent behavioral-oracle invariant tests in `lib/review/storageQuota.invariant.test.ts` and verify local mutations are killed.
- [x] 2.4 Capture fresh ordered live visual proof screenshots across mobile, large text, and desktop (countdown, summary, game) and run `openspec validate fix-storage-full-last-card --strict`, `npm run lint`, `npm run typecheck`, `gitleaks`, Knip, `jscpd`, Vitest, and diff coverage (100%).
