## Why

When Web Share is available on a device whose `navigator.canShare({ files })` returns false (or is absent), `ShareTodayButton` and `MilestoneShareButton` fall back to text sharing (`navigator.share({ text })`). Previously, only the file-share path checked for `AbortError`. Dismissing the text share sheet fell through to downloading `poke-memory.png` or copying the text to the clipboard (#2340).

## What Changes

- Extract a single shared 4-path share cascade in `lib/share/shareFallback.ts` (`executeShare` and `isShareAbortError`) used by both `ShareTodayButton` and `MilestoneShareButton`.
- Stop quietly on `AbortError` for both the file-share path and the text-share path, without downloading the PNG, writing to the clipboard, or showing a status message.
- Keep fallback to PNG download and clipboard intact for genuine non-`AbortError` share failures or unavailable Web Share.
- Add red-before-green regression tests on both share buttons and a 1,000-iteration seeded property test covering share capability, error types, and fallback invariants.

## Capabilities

### Modified Capabilities

- `journey-badges-and-sharing`: Update `Share fallback order (baseline)` so dismissing the text share sheet (`AbortError`) stops quietly instead of downloading or copying.

## Impact

- `lib/share/shareFallback.ts` (new shared helper)
- `lib/share/shareFallback.test.ts` (unit + seeded invariant tests)
- `components/review/ShareTodayButton.tsx` and `components/review/ShareTodayButton.test.tsx`
- `components/journey/MilestoneShareButton.tsx` and `components/journey/MilestoneShareButton.test.tsx`
- No new UI chrome, buttons, settings, or copy strings.
