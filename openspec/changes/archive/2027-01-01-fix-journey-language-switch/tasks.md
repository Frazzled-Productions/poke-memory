# Tasks

- [x] Reproduce #2339 with RED-before-GREEN Vitest regression tests in `app/journey/page.test.tsx`.
- [x] Implement pure reload coordinator and locale resolution in `lib/journey/settingsReload.ts`.
- [x] Wire `app/journey/page.tsx` to `SETTINGS_SAVED_EVENT`, cross-tab `KEY_SETTINGS` storage events, self-save suppression during `awardNewBadges`, async load cancellation, staged post-log local commits, and skeleton hiding of stale deferred sections during delayed cloud pulls.
- [x] Add 300-seed deterministic property/invariant tests in `lib/journey/settingsReload.invariant.test.ts`.
- [x] Verify 2 local mutation kills, OpenSpec strict validation, lint, typecheck, gitleaks, and 100% diff coverage.
