## 1. Device-only settings (#2353, #2317)

- [x] 1.1 Failing tests first through the real sign-in page and Restore from cloud, in `components/sync/replaceLocalFlows.test.tsx`.
- [x] 1.2 Shared module used by Keep local, Keep cloud, a new device and Restore from cloud, verified by 1.1.
- [x] 1.3 Superuser exit keeps device-only keys, verified in `components/superuser/SuperuserContext.test.tsx`.

## 2. Failed saves and repeated cards (#2459)

- [x] 2.1 Failing tests first for cards, fallback and settings write failures, verified by 1.1's file and `lib/sync/replaceLocal.invariant.test.ts`.
- [x] 2.2 Guest restore shows the existing error and does not reload, verified in `app/settings/page.test.tsx`.
- [x] 2.3 Repeated cards refused, distinct locales accepted, verified in `lib/backup/io.test.ts`.

- [x] 2.4 Failing tests first for the open page after a failure, with no reload: grade, try again, sign in again. Verified in `components/sync/replaceLocalFlows.test.tsx` and the property test.
- [x] 2.5 A replacement save that leaves IndexedDB as it was when refused, verified by 2.4 and `lib/idb/db.test.ts`.

- [x] 2.6 Failing tests first for one failed read, of the session and of another key, at sign-in (cloud full and empty), signed-in restore and background pull. Verified in `components/sync/replaceLocalFlows.test.tsx`.
- [x] 2.8 Failing tests first for a session record that can never be read, at sign-in, pull and each restore, and for one that becomes readable later. Verified in `components/sync/replaceLocalFlows.test.tsx`.
- [x] 2.9 A failure turns off one record only, verified in `lib/idb/db.test.ts`.
- [x] 2.7 `readSession` where a missing session decides something, and a check before a replacement save. Verified by 2.6 and `lib/idb/db.test.ts`.

## 3. Pins

- [x] 3.1 Same-day merge rule and its prior-day control in `lib/sync/cloud.test.ts`; changing `>=` to `>` fails it.
- [x] 3.2 Seeded property test over random orders of keep local, keep cloud, restore and failed saves.
- [x] 3.3 Practice badge save (#2352, merged in #2470) in `components/review/badgeWithToken.test.tsx`: the old `ReviewSession.tsx` fails both tests, the same-grade token included.
