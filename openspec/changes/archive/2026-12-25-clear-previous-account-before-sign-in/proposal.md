## Why

When a second person signs in on a device that still holds the first person's data, the second account can get the first person's cards (#2475). Signing in with GitHub or Google pushed them into the new account's cloud; signing in with a username left them on the device as the second person's.

## What Changes

- The app learns who signed in only after the previous account's data is archived and cleared, and the page then reloads.
- If that data cannot be cleared, nobody is signed in on this device until a later load succeeds.
- One failed storage read or delete no longer leaves cards out of the archive, or behind on the device.
- The device's owner is recorded as soon as someone signs in, and kept by a progress reset, so their cards are never taken for a guest's.
- A tab left open under the previous account stops saving and sending, and reloads. The server refuses queued grades that name someone else.
- If the previous account's data cannot be archived, the switch stops. An archive too big for localStorage goes to IndexedDB, so a long grade log does not block it.

## Capabilities

### Modified Capabilities

- `accounts-and-auth`: when a signed-in user appears.
- `cloud-sync` and `local-data-and-backup`: the account switch itself.

## Also touches

- Sign-in: both doors. A switch adds one page reload.
- Guest mode (localStorage): no change, because a guest's data has no owner and is claimed as before.
- Review and quiz screens (home), Pokédex, Pasture, Stats, Journey, Settings and What's new: no change of their own; they no longer see a new user early.
- Cloud sync and database migrations: no schema change. `POST /api/sync` answers 403 to a payload naming another user; older clients name nobody and work as before.
- Superuser mode and QA-seed scenarios: no change, because their keys stay on the device as before. The test-only mock user skips the guard, as it is one fixed user.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale), accessibility (keyboard, screen reader, reduced motion) and README screenshots: no change, because nothing on screen is new.
- Push notifications and the service worker (offline): no change to the worker. Its stored queue now names its owner, and it already drops a queue the server answers with 403. Reminders are not touched: see out of scope.
- Privacy notice and sub-processors: no change to the text; the app now does what it says.
- Changelog fragments and the release: one `fixed` fragment. CI and GitHub Actions: no workflow change; the real-auth browser job runs two more tests.

## Out of scope

- The previous account's reminders, which keep arriving on a shared device (#2477).
- What a device shows when a switch cannot be made: the previous person's cards, as after a sign-out (#2477).
- Cards that may already have crossed between accounts: this change does not look for or remove them.

## Owner decisions

- 24 December 2026: fix this in its own small change, separate from the restore work.

## Removes

The guard call inside `useSignInPull`, which raced every other reader.

## Clarifications

None needed on 24 December 2026.
