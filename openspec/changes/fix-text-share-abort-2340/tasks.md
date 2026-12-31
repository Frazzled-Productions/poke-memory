## 1. Regression tests

- [x] 1.1 Add failing regression tests in `components/review/ShareTodayButton.test.tsx` and `components/journey/MilestoneShareButton.test.tsx` proving `AbortError` on text share stops without PNG download or clipboard write.

## 2. Shared pure-core implementation

- [x] 2.1 Extract `executeShare` and `isShareAbortError` into `lib/share/shareFallback.ts` and wire both `ShareTodayButton` and `MilestoneShareButton` to use it.
- [x] 2.2 Add unit tests and a 1,000-iteration seeded invariant test in `lib/share/shareFallback.test.ts`.

## 3. Verification

- [x] 3.1 Run `openspec validate fix-text-share-abort-2340 --strict`, `npm run lint`, `npm run typecheck`, `knip`, `jscpd`, Vitest, and 100% diff coverage.
