## Decisions

- **A mark in localStorage, written before anything else and removed last.** The two bugs are the same one: the next load could not tell a half-finished device from a whole one. With `archived` set it knows the archive is whole and must not be made again; without it, nothing had been cleared.
- **The archive is deleted after the mark.** Cut between the two, a spare archive is left, which the next one replaces. The other order could lose it.
- **The mark also stops saves in every page**, from before the archive is made, so nothing can land between the archive and the clear.
- **A resumed clear that fails keeps the mark.** The device may be half empty, so saving on top of it would be worse than not saving.
- **Only this browser's subscription ends on a switch.** The new account's session cannot delete the previous one's row, and should not be able to. Ending the subscription kills the endpoint, and the daily route already deletes a row whose endpoint is gone.
- **A browser where IndexedDB exists but never opens cannot switch accounts.** Its data may be there and cannot be checked. A browser with no IndexedDB can.

## Unchanged behaviour

- WHEN a guest signs in THEN their progress SHALL CONTINUE TO be kept and claimed.
- WHEN a player signs out THEN their cards SHALL CONTINUE TO stay on the device.
