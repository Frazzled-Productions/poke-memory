## Root cause

`AuthProvider` gave `user` to the whole app at once. `guardAccountSwitch` started at that same moment inside `useSignInPull`, so the sign-in page, Practice and the grade queue read the previous account's data while it was still being cleared. Seen in real Chromium on `qa`, through both doors.

## Decisions

- **Guard in the provider, not in each reader.** Everything that acts for a user starts from `user`, so holding it back covers readers written later too.
- **Reload after a switch.** Cards, settings and streak already in memory came from the previous account.
- **Fail closed.** If the cards cannot be deleted, the new user is not signed in here. Showing them someone else's cards is worse.
- **A database that cannot be opened twice running counts as empty**, because a browser with no IndexedDB looks the same and must still be able to switch.

## Unchanged behaviour

- WHEN a guest signs in THEN their progress SHALL CONTINUE TO be kept and claimed.
- WHEN the same user signs in again THEN nothing SHALL CONTINUE TO be cleared, and no reload happens.
- WHEN a user returns after someone else THEN their archive SHALL CONTINUE TO be restored.
