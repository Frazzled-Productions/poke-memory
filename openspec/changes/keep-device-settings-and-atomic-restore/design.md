## Root cause

Each fault was seen at runtime, in tests that failed on `qa` first.

- **Device-only settings.** `DEVICE_LOCAL_KEYS` was applied by the diff push and the background pull only. The sign-in page, Restore from cloud and the superuser exit each had their own copy of "save the cloud's settings" without it, and Keep local pushed the whole object.
- **Partial saves.** `applyBackup` ignored `saveSession`'s result. The sign-in page did too, and then moved the sync cursors on. Restore from cloud checked it, but only after saving settings, streak and grade log.
- **Repeated cards.** `validateBackup` never compared cards with each other.

## Decisions

- **One module, not four fixes.** The copies drifting apart is what caused this.
- **Cards first, then settings, then undo if settings fail.** Cards are the large write, so they fail first. Streak and grade log follow, best-effort as before.
- **A write that only reached the localStorage fallback counts as failed here.** The next load reads the old IndexedDB copy (#2236), which would pair old cards with new settings.
- **The chosen side's languages win over the other side's removals.** The plain union a pull uses would drop a language the player is learning on the side they just picked.
- **The superuser exit skips the union.** Its contract is to wipe whatever QA changed locally.

## Unchanged behaviour

- WHEN a background pull runs THEN it SHALL CONTINUE TO merge as it does today.
- WHEN a signed-in player restores a backup THEN cards SHALL CONTINUE TO only move forward, with settings left alone.
- WHEN a cloud part could not be read THEN this device SHALL CONTINUE TO keep its own.
