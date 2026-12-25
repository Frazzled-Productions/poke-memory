## 1. Account switch (#2475)

- [x] 1.1 Failing tests first: the real provider, guard and storage in `components/auth/accountSwitch.test.tsx`, and both doors in a real browser in `e2e/auth-real.spec.ts`.
- [x] 1.2 Run the guard before exposing the user, and reload after a switch, verified by 1.1.
- [x] 1.3 Read and delete with one retry, all keys or none, and refuse the switch when the delete fails, verified by 1.1, `lib/idb/db.test.ts` and `lib/sync/guardAccountSwitch.test.ts`.

## 2. After the independent review

- [x] 2.1 Failing tests first for the reset, the failed first pull and the open Practice tab, the last also in a real browser.
- [x] 2.2 Record the owner before the first pull and keep it on a reset, verified by 2.1 and `app/auth/callback-complete/page.test.tsx`.
- [x] 2.3 Stop a stale page saving and sending, and refuse another user's queue on the server, verified by 2.1 and `app/api/sync/route.test.tsx`.
- [x] 2.4 Stop the switch when archiving fails, spill a big archive to IndexedDB, and keep one that is not fully restored, verified by `components/auth/accountSwitch.test.tsx` and `lib/storage/userArchive.test.ts`.
- [x] 2.5 One switch at a time across tabs, verified by `components/auth/accountSwitch.test.tsx`.
