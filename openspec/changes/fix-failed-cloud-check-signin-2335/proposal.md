## Why

`hasCloudData` (`lib/sync/cloud.ts`) previously caught every failure and returned `false`, while `/auth/callback-complete` wrapped it in a `try`/`catch` expecting a throw. As a result, a failed first cloud check on sign-in looked identical to an empty cloud: players with local reviewed cards pushed them and stamped `ownerUserId` without seeing the conflict picker, and players with no local cards stamped `ownerUserId` and redirected home with no error screen (#2335).

## What Changes

- Change `hasCloudData` (`lib/sync/cloud.ts`) to return `Promise<boolean | null>`, returning `null` when the query returns an error, throws, or yields anything other than a non-negative safe integer count (`Number.isSafeInteger(count) && count >= 0`), so callers can distinguish an unreachable or malformed cloud response from a confirmed empty cloud.
- Handle `hasCloud === null` in `app/auth/callback-complete/page.tsx` by showing the existing "Could not reach the cloud" error screen with `Retry`, without pushing local cards, stamping `ownerUserId`, or navigating away.
- Add unit tests and a 1,000-iteration seeded invariant test in `lib/sync/cloud.test.ts` (including negative, fractional, non-finite, and unsafe-integer counts), plus an unmocked `hasCloudData` integration suite in `app/auth/callback-complete/page.cloudError.test.tsx` covering error display, negative/fractional counts reaching `Retry` without writes, and `Retry` recovery.

## Capabilities

### Modified Capabilities

- `accounts-and-auth`: Update `Callback-complete sorts the first arrival by what data exists (baseline, current behaviour)` so a failed `hasCloudData` check shows the error screen with Retry instead of counting as an empty cloud.

## Impact

- `lib/sync/cloud.ts` and `lib/sync/cloud.test.ts`
- `app/auth/callback-complete/page.tsx` and `app/auth/callback-complete/page.cloudError.test.tsx`
- No new UI chrome, buttons, settings, or copy strings (reuses the existing error screen and Retry button).
