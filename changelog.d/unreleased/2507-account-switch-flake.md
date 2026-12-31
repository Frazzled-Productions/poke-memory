---
kind: fixed
issue: 2507
---
- Prevented stale errors from a closing IndexedDB connection generation from disabling keys on the new connection, and replaced fixed sleeps in `accountSwitch.test.tsx` with deterministic auth-settlement waits.
