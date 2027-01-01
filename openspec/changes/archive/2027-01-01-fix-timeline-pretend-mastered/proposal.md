# Proposal: Start pretend-all-mastered timeline at full on far left (#2341)

## Why
Under superuser `pretendAllMastered`, `buildCollectionTimeline` synthesised events at `nowMs - 90 days - 1 ms`. Because `buildPastTimeline` snaps the first checkpoint back to UTC midnight of that day (or Sunday midnight in the weekly region when `nowMs` is exact UTC midnight), `past[0].atMs` always fell before `syntheticMs`, making the far left of the timeline slider read 0 introduced and 0 mastered before jumping to 100% on the next step.

## What Changes
- Extract pure UTC-midnight window helpers (`utcDayStartMs`, exported `dailyWindowStartMs`) in `lib/timeline/reconstruct.ts` and share `dailyWindowStartMs(nowMs)` between `buildPastTimeline` and `forceAllMastered` synthesis so `syntheticMs` always coincides with `past[0].atMs`.
- Add RED-before-GREEN regression tests in `lib/timeline/reconstruct.test.ts` (including noon and UTC midnight boundaries) and a 300-seed deterministic invariant suite in `lib/timeline/reconstruct.invariant.test.ts`.

## Non-Goals
- No UI changes to `CollectionTimeline` or superuser controls.
- No changes to non-superuser replay or forgetting projection semantics.
