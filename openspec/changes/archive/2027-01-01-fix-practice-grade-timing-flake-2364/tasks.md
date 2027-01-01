# Tasks

- [x] Profile `e2e/practice-grade-timing.spec.ts` against a local production build (`next start`) to diagnose why steady-state swaps consistently hit the 150 ms `DECODE_GRADE_TIMEOUT_MS` ceiling.
- [x] Isolate steady-state measurements in `e2e/practice-grade-timing.spec.ts` (`serviceWorkers: "block"`, `waitForLoadState("networkidle")`, `MutationObserver`, inter-grade persistence settle, deterministic `swapMs < gradeLogPersistedMs` assertion, and `#1299` constant rename).
- [x] Stress-test `e2e/practice-grade-timing.spec.ts` across 10 repeats with 4 parallel Chromium workers against `next start` (10/10 pass, ~19-21 ms steady-state median).
- [x] Run `openspec validate --strict`, `npm run lint`, `npm run typecheck`, `knip`, `jscpd`, and em-dash checks.
