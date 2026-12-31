## 1. Implementation

- [x] 1.1 Create pure generation-tracked undo slot helpers in `lib/review/undoSlot.ts`.
- [x] 1.2 Wire `undoSlotRef` in `components/review/ReviewSession.tsx` so every new grade clears any prior armed snapshot immediately and stale in-flight persistence cannot re-arm an older grade.

## 2. Verification

- [x] 2.1 Add red-before-green regression tests in `components/review/ReviewSession.test.tsx` covering quota/unknown save failures, rapid async race, recovery on grade C, and `ja`/`zh-Hans`/`zh-Hant` locales.
- [x] 2.2 Add 300-seed deterministic invariant tests in `lib/review/undoSlot.invariant.test.ts` and kill 2 local mutations.
- [x] 2.3 Run `openspec validate fix-guest-undo-failed-save --strict`, `npm run lint`, `npm run typecheck`, `gitleaks`, Knip, `jscpd`, Vitest, and diff coverage (100%).
