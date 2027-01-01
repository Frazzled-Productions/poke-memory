# Eliminate Practice Grade-Timing E2E Flake Without Weakening Bounds (#2364)

## Why

`e2e/practice-grade-timing.spec.ts` intermittently failed on CI (`329 ms` median against the `250 ms` bar on PR #2359 and promotion #2414) even when the app had not changed.

Profiling against a local production build (`next start`) revealed that even on an idle machine, every single grade sample took ~172-183 ms and incremented `slowSpriteLoadCount` (hitting `DECODE_GRADE_TIMEOUT_MS = 150 ms` on every card) because:

1. Each fresh Playwright `BrowserContext` registered `/sw/sw.js` and immediately downloaded ~75 precache assets (~3.7 MB) over HTTP/1.1's 6-connection limit to `next start`.
2. Even with Service Workers blocked, grading started the instant `Reveal` appeared while initial boot chunks and `SpritePreloader`'s cold-start burst held up image decodes for ~1.3 s.
3. The test polled for the next `Reveal` button via `setTimeout(..., 16)` (adding polling jitter) and started grading card `i + 1` while card `i`'s background `saveSession` + `appendGradeEntry` cascade was still running.

## What Changes

- Block first-visit Service Worker installation (`test.use({ serviceWorkers: "block" })`) and wait for `page.waitForLoadState("networkidle")` before starting the measurement loop in `e2e/practice-grade-timing.spec.ts`.
- Replace `setTimeout(..., 16)` polling with a `MutationObserver` on `document.body`, wait for `poke-memory:grade-log-appended` after recording each `swapMs`, and assert `swapMs < gradeLogPersistedMs` on every steady-state sample so `#1191`'s swap-before-persistence order is verified deterministically alongside the unchanged `250 ms` median / `600 ms` max guards.
- Rename `SESSION_WITH_SIX_DUE_NAME_CARDS` to `SESSION_WITH_EIGHT_DUE_NAME_CARDS` (cleaning up the `#1299` review nit).

## Impact

- `e2e/practice-grade-timing.spec.ts` (test-only fix; no production runtime changes, steady-state local median drops from ~180 ms to ~19-21 ms).
