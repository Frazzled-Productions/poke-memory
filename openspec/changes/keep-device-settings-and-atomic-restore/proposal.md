## Why

Choosing between two copies of a player's data, or restoring one, can change things it should not:

- Keep local, Keep cloud, Restore from cloud and the superuser exit carry one device's visit count and active language to another (#2353, #2317).
- A backup restore whose cards cannot be saved still replaces the settings and reloads as if it had worked (#2459, #2239). Keep cloud and Restore from cloud have the same fault.
- A backup file may hold two conflicting copies of one card (#2459).

## What Changes

- One module, `lib/sync/replaceLocal.ts`, replaces this device's data for all of these. Device-only settings stay put, and a failed save changes nothing.
- Keep cloud and Restore from cloud keep the cloud's progress in every learning language at once. Before, only the active language's cards arrived, and the rest waited for the next pull.
- Restore from cloud also takes the reminder hour.
- A file with two copies of one card is refused.

## Capabilities

### Modified Capabilities

- `settings-onboarding-and-i18n`: the device-local rule holds on every path.
- `accounts-and-auth`: a Keep cloud that cannot save changes nothing.
- `local-data-and-backup`: the guest restore is all or nothing, and repeated cards are refused.

## Also touches

- Settings: Import shows the existing "Couldn't save the backup on this device" message to guests too. It is already translated.
- Sign-in: the picker looks the same. A save failure shows the existing error screen.
- Cloud sync and database migrations: no schema change. The background pull is unchanged. New tests pin its same-day rule.
- Guest mode (localStorage): stored shapes are unchanged.
- Superuser mode and QA-seed scenarios: the exit keeps the device's visit count and active language.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no wording changes.
- Review and quiz screens (home), Pokédex, Pasture, Stats, Journey and What's new: no change, because they only read the result.
- Push notifications and the service worker (offline): the reminder hour is restored on this device; the server's copy is untouched.
- Privacy notice and sub-processors: no change; slightly less is sent to the cloud.
- Accessibility (keyboard, screen reader, reduced motion): the guest error uses the existing alert.
- README screenshots: no change. Changelog fragments and the release: one `fixed` fragment. CI and GitHub Actions: no change.

## Out of scope

- The Settings page saving its page-load copy (#2307).
- Session saves after an IndexedDB failure being hidden on reload, elsewhere in the app (#2236).
- A grade log that fails to save after the cards were saved: it still turns IndexedDB off for that page, as today (#2236).
- The English-only sign-in picker and its error text.

## Owner decisions

- 23 December 2026: device-only settings never cross over on keep local, keep cloud or restore, and a failed save changes nothing.
- 23 December 2026: no new or changed on-screen words.

## Removes

The two copies of "apply the cloud" in the sign-in page and Restore from cloud.

## Clarifications

None needed on 23 December 2026: the issues and the decisions above state the expected behaviour.
