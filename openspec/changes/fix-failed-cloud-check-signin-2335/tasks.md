## 1. Regression tests

- [x] 1.1 Add failing regression tests in `lib/sync/cloud.test.ts` and `app/auth/callback-complete/page.cloudError.test.tsx` (using the real `hasCloudData`) proving a failed first cloud check returned `false` and bypassed the error screen.

## 2. Implementation

- [x] 2.1 Return `null` from `hasCloudData` on query error, thrown exception, or any count that is not a non-negative safe integer (`Number.isSafeInteger(count) && count >= 0`) in `lib/sync/cloud.ts`.
- [x] 2.2 Treat `hasCloud === null` as an error state in `app/auth/callback-complete/page.tsx` without pushing, stamping `ownerUserId`, or navigating.
- [x] 2.3 Add a 1,000-iteration seeded invariant test in `lib/sync/cloud.test.ts` and negative/fractional (`-1`, `0.5`, `1.5`) integration tests in `app/auth/callback-complete/page.cloudError.test.tsx`.

## 3. Verification

- [x] 3.1 Run local mutation checks, `openspec validate fix-failed-cloud-check-signin-2335 --strict`, `npm run lint`, `npm run typecheck`, Knip, `jscpd`, gitleaks, Vitest, and 100% diff coverage.
