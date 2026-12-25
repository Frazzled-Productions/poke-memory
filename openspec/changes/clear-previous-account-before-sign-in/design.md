## Root cause

`AuthProvider` gave `user` to the whole app at once. `guardAccountSwitch` started at that same moment inside `useSignInPull`, so the sign-in page, Practice and the grade queue read the previous account's data while it was still being cleared. Seen in real Chromium on `qa`, through both doors.

## Decisions

- **Guard in the provider, not in each reader.** Everything that acts for a user starts from `user`, so holding it back covers readers written later too.
- **Reload after a switch.** Cards, settings and streak already in memory came from the previous account.
- **Fail closed.** If the data cannot be archived or the cards cannot be deleted, the new user is not signed in here. Showing them someone else's cards is worse.
- **A database that cannot be opened twice running counts as empty**, because a browser with no IndexedDB looks the same and must still be able to switch.

- **Record the owner before the first pull.** Recording it at the end of a pull left a gap after a failed pull and after a reset. `claimPending` keeps what the late stamp was really for: knowing that a guest's progress is still to be dealt with.
- **Check in the storage and cloud helpers, not in each caller.** Many places save; all of them go through a few helpers, and an RPC such as the progress reset names no user, so the server cannot catch it.
- **Clear IndexedDB again after recording the owner.** Another tab may save between the first clear and the record it checks.
- **The server check needs no database change.** It covers the seconds between B's cookie and the switch, which no check in the browser can.
- **An owner record that cannot be read is somebody's.** Its data is archived as `unreadable`, not offered to the next account.

## Unchanged behaviour

- WHEN a guest signs in THEN their progress SHALL CONTINUE TO be kept and claimed.
- WHEN the same user signs in again THEN nothing SHALL CONTINUE TO be cleared, and no reload happens.
- WHEN a user returns after someone else THEN their archive SHALL CONTINUE TO be restored.
