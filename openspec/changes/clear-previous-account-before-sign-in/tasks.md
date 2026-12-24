## 1. Account switch (#2475)

- [x] 1.1 Failing tests first: the real provider, guard and storage in `components/auth/accountSwitch.test.tsx`, and both doors in a real browser in `e2e/auth-real.spec.ts`.
- [x] 1.2 Run the guard before exposing the user, and reload after a switch, verified by 1.1.
- [x] 1.3 Read and delete with one retry, all keys or none, and refuse the switch when the delete fails, verified by 1.1, `lib/idb/db.test.ts` and `lib/sync/guardAccountSwitch.test.ts`.
