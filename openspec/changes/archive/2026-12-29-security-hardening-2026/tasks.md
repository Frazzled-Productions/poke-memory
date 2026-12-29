## 1. Harden boundaries
- [x] 1.1 Refresh dependency tree and verify with npm audit.
- [x] 1.2 Apply browser policies and verify with headers.test.ts and optimiser Playwright.
- [x] 1.3 Bound writes and fail closed. Verify with sync, feedback, resubscribe and gateway tests.
- [x] 1.4 Guard salts, sprite URLs and breadcrumbs. Verify with rateLimitIp, stored-theme and sentryPrivacy tests.
- [x] 1.5 Configure the ephemeral rate-limit salt in CI and verify with the auth-real Playwright project.
