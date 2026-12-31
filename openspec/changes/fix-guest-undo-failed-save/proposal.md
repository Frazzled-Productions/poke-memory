## Why

When a guest (or superuser-guarded session without a cloud hold) grades card A with a succeeding save and then grades card B with a failing save, nothing cleared the previously armed undo snapshot because `commitHeld` only fires when a signed-in hold exists. The Undo button stayed visible beside the storage-full banner, and pressing Undo or Cmd/Ctrl+Z reverted the session back to before card A, undoing two grades instead of staying off (#2347).

## What Changes

- Add a pure generation-tracked Undo slot module (`lib/review/undoSlot.ts`) with `createUndoSlot`, `clearUndoSlot`, `armUndoSnapshot`, and `takeUndoSnapshot`.
- In `components/review/ReviewSession.tsx`, clear the Undo slot immediately whenever a new grade commits to visible state (for all users, including guests and superuser-guarded sessions) and guard async arming with the grade's generation token so an older in-flight save cannot re-arm a stale snapshot after a newer grade starts.
- Add red-before-green regression tests in `components/review/ReviewSession.test.tsx` (covering `quota` failure, `unknown` failure, rapid in-flight grade A vs failing grade B race, post-failure recovery on grade C, and `ja`/`zh-Hans`/`zh-Hant` locales) plus a 300-seed deterministic property/invariant suite in `lib/review/undoSlot.invariant.test.ts`.

## Capabilities

### Modified Capabilities

- `review-session`: Update `Undo reverts one grade while it is still on the device (baseline)` so starting any new grade immediately clears any previously armed Undo snapshot for guests and signed-in players alike, keeping Undo off after a failed save.

## Impact

- `lib/review/undoSlot.ts`, `components/review/ReviewSession.tsx`
- `lib/review/undoSlot.invariant.test.ts`, `components/review/ReviewSession.test.tsx`
