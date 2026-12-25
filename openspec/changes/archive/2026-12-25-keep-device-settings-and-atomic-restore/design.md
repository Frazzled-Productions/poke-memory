## Root cause

Each fault was seen at runtime, in tests that failed on `qa` first.

- **Device-only settings.** `DEVICE_LOCAL_KEYS` was applied by the diff push and the background pull only. The sign-in page, Restore from cloud and the superuser exit each had their own copy of "save the cloud's settings" without it, and Keep local pushed the whole object.
- **Partial saves.** `applyBackup` ignored `saveSession`'s result. The sign-in page did too, and then moved the sync cursors on. Restore from cloud checked it, but only after saving settings, streak and grade log.
- **Repeated cards.** `validateBackup` never compared cards with each other.

## Decisions

- **One module, not four fixes.** The copies drifting apart is what caused this.
- **Settings first, quietly, then cards; settings go back if the cards fail.** Settings are small enough to put back, so the cards are never written and then undone. Streak and grade log follow, best-effort as before.
- **A replacement never falls back to localStorage while IndexedDB can be opened.** `saveSession` does, and turns IndexedDB off until the next page load (#2236). That is unsafe here: the error keeps the page open, so later grades went to a copy the next load ignores, a second try reported success and lost the cards, and with both stores full the page saw no cards at all. A refused write now leaves IndexedDB on, so the open page carries on with what it had.
- **A tab already in the fallback tries IndexedDB again**, because that is what the reload after a restore reads.
- **The chosen side's languages win over the other side's removals.** The plain union a pull uses would drop a language the player is learning on the side they just picked.
- **The superuser exit skips the union.** Its contract is to wipe whatever QA changed locally.
- **"No session" has to be told apart from "could not read it".** `loadSession` answers null for both. That was harmless while a failed read left every later save in localStorage, but a replacement that tries IndexedDB again would overwrite cards the page never saw. `readSession` reports the difference, and is used where "none" decides something. It reads twice, so one failure costs the player nothing.
- **A record that can never be read must not trap the player.** After two failed reads the page uses localStorage, as before this change, and leaves the record alone. The guest's cards are back on any later load that can read it.
- **A failure turns off one record, not all of IndexedDB.** Otherwise a grade log that can never be read would hide the readable session on every load.
- **A replacement checks what is stored before writing with IndexedDB off.** An empty localStorage is not the only sign: after a failed read Practice saves a fresh session there, so the stored cards are compared, not just looked for.
- **The signed-in backup restore uses the same save.** It also stays on the page after an error.

## Unchanged behaviour

- WHEN an ordinary grade's IndexedDB write fails THEN it SHALL CONTINUE TO fall back to localStorage, with #2236 still open.
- WHEN a background pull runs THEN it SHALL CONTINUE TO merge as it does today.
- WHEN a signed-in player restores a backup THEN cards SHALL CONTINUE TO only move forward, with settings left alone.
- WHEN a cloud part could not be read THEN this device SHALL CONTINUE TO keep its own.
