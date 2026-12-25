## Why

The account switch (#2476) can be cut off halfway: a username sign-in starts it in a page that is already being replaced. Cut after the previous account's cards were deleted, the next load archived an empty device over their good archive. Cut later, the new account's archive was never restored. Either way unsent reviews were lost. Separately, reminders kept arriving after a sign-out and told the next person how many cards the last one had due (#2477).

## What Changes

- A switch leaves a mark until it is over, and the next load finishes one that was cut off.
- The owner's ordinary load no longer waits for another tab.
- A switch stops when IndexedDB does not open, because the cards may still be in it.
- Signing out, or another account taking over, ends this browser's reminders.
- Resetting progress and deleting an account name the account they mean, and the server refuses a mismatch.

## Capabilities

### Modified Capabilities

- `accounts-and-auth`: finishing a switch; sign-out.
- `local-data-and-backup`: when an archive is written and deleted.
- `push-notifications`: reminders end with the account.
- `cloud-sync`: reset and deletion name their account.

## Also touches

- Sign-in: a load that finds a cut-off switch reloads once.
- Guest mode (localStorage): no change.
- Review and quiz screens (home), Pokédex, Pasture, Stats, Journey and What's new: no change.
- Settings: the reminder toggle is off after signing in again, because the browser is no longer subscribed.
- Cloud sync and database migrations: no schema change. Older clients that name nobody still work.
- Superuser mode and QA-seed scenarios: no change.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale), accessibility (keyboard, screen reader, reduced motion) and README screenshots: no change, because nothing on screen is new.
- Push notifications and the service worker (offline): the worker is unchanged.
- Privacy notice and sub-processors: less is kept than the notice says. Its list of when a subscription is deleted could add sign-out; that wording waits for approval (#2477).
- Changelog fragments and the release: one `fixed` fragment. CI and GitHub Actions: no workflow change.

## Out of scope

- Anything that needs new wording (#2477), and two smaller sync leftovers (#2479).

## Owner decisions

- 25 December 2026: stop reminders on sign-out and on an account switch, and refuse a mismatched reset or deletion.

## Removes

The second clear of IndexedDB in the guard: the mark already stops other pages saving.

## Clarifications

None needed on 25 December 2026.
