# Preserve Mid-Flight Re-Grades During Push Queue Drain (#2333)

## Why

When a user grades a card, its push drain starts, and the user re-grades the same card before that drain resolves, `usePerGradeSync` previously filtered the queue by `cardLocaleKey` (`id:locale`) alone. Because the newer re-grade shares the same key as the stale in-flight entry, the resolving push removed the newer re-grade from `pendingQueueRef` and cleared the persisted queue, leaving the cloud on the older state until another grade occurred.

## What Changes

- Extract pure queue upsert and post-drain reconciliation (`lib/sync/pendingQueueReconcile.ts`) that stamps each queued card with a strictly monotonic revision (`rev`).
- Reconcile `pendingQueueRef` against the sent entry revisions after `drainQueue` resolves, keeping entries whose key was absent from `sent`, whose `rev` changed mid-flight, or whose sent push failed transiently.
- Clear `consecutiveFailuresRef` whenever `anySucceeded || !anyTransientlyFailed` so stale `23514` rejections alongside a surviving mid-flight re-grade are never counted as transient push failures.
- Update the `cloud-sync` OpenSpec baseline scenario `Same card re-graded during a drain` to reflect the fixed behaviour.

## Impact

- `lib/sync/pendingQueueReconcile.ts` (new pure helper)
- `lib/sync/pendingQueueReconcile.test.ts` (unit + 1,000-iteration seeded property tests)
- `lib/sync/usePerGradeSync.ts` (revision-stamped queue entries + reconciliation)
- `components/sync/usePerGradeSync.test.tsx` (regression tests for single-card `ok`, single-card `23514` rejection, 3 consecutive stale rejections, and multi-card batch drains)
