## 1. Updates during a download (#2356)

- [x] 1.1 Failing tests first in `components/pwa/ServiceWorkerProvider.test.tsx`: held while running, let through after it finishes, fails or is stopped.
- [x] 1.2 Check `isDownloading()` before asking the worker to activate, verified by 1.1.

## 2. Build checks (#2357)

- [x] 2.1 Failing tests first in `scripts/build-sw.test.mjs`, running the real script with no `.next`, a partial one and a good one.
- [x] 2.2 Check for `/_next/static/` files in the manifest and the emitted worker, verified by 2.1 and a full `npm run build`.
