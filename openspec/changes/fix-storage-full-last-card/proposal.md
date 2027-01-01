## Why

When a user grades the last active card in a Practice session and `saveSession` fails because browser storage is full, `ReviewSession` transitions to the end-of-session screen (or the countdown screen when waiting for the next due card). Previously, `StorageQuotaBanner` was only rendered on active card screens, so the failure was silently hidden on countdown and end screens (#2346).

## What Changes

- Hoist the floating alert notices (`StorageQuotaBanner` and `GradeErrorBanner`) in `ReviewSession` above the `effectiveCard === null` branch so they render inside `<FloatingOverlay position="top">` on the countdown screen, the end-of-session summary screen, and the end-of-session Higher or Lower view, as well as active card screens.
- Add `floatingNotices` rendering inside `<FloatingOverlay position="top">` for `ReviewCardLayout` when `variant === "countdown"`.
- Extract a pure `reduceStorageQuota` state reducer in `lib/review/useStorageQuota.ts` with deterministic seeded behavioral-oracle invariant tests in `lib/review/storageQuota.invariant.test.ts`, plus rendered `#floating-top-stack` visibility and dismissal tests across countdown, summary, and Higher or Lower screens in `components/review/ReviewSession.test.tsx`.

## Capabilities

### Modified Capabilities

- `review-session`: Update `Saved sessions live in IndexedDB with a localStorage fallback (baseline)` so the dismissible storage banner renders on countdown and end screens as well as active card screens whenever a save fails.

## Impact

- `components/review/ReviewSession.tsx`, `components/review/ReviewCardLayout.tsx`, `lib/review/useStorageQuota.ts`
- Regression and invariant tests in `components/review/ReviewSession.test.tsx`, `components/review/ReviewCardLayout.test.tsx`, `lib/review/storageQuota.invariant.test.ts`
