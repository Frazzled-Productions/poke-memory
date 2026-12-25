## 1. Finish the switch

- [x] 1.1 Failing test first: cut the page off at every storage write in turn, then sign in as either account or nobody, in `components/auth/accountSwitch.test.tsx`.
- [x] 1.2 Mark, resume and delete the archive last, verified by 1.1.
- [x] 1.3 Check the owner before the lock, and stop when IndexedDB does not open, verified by `components/auth/accountSwitch.test.tsx` and `lib/idb/db.test.ts`.

## 2. Reminders and the two calls that named nobody

- [x] 2.1 End this browser's reminders on sign-out and on a switch, verified by failing tests first in `components/auth/accountSwitch.test.tsx`.
- [x] 2.2 Name the account in a reset and a deletion and refuse a mismatch, verified by failing tests first in `lib/db/gateway.test.ts`.
