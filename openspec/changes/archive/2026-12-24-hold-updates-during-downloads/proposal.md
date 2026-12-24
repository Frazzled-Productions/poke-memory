## Why

- Leaving the app during an offline download can reload it for an update and end the download, about 166 MB (#2356).
- The service worker build passes both its checks with no Next build present, so it could ship a worker that cannot open the app offline (#2357).

## What Changes

- A running offline download holds the update back, as a review session does.
- The build checks look for the app's own files in the precache list.

## Capabilities

### Modified Capabilities

- `pwa-and-whats-new`: the silent update and the service worker build.

## Also touches

- Push notifications and the service worker (offline): only when an update is let through, and the build checks. The worker's own code is unchanged.
- Settings: the download panel is unchanged.
- Review and quiz screens (home), Pokédex, Pasture, Stats, Journey and What's new: no change, because none of them decides on updates.
- Guest mode (localStorage), cloud sync and database migrations: no change, because nothing is stored differently.
- Superuser mode and QA-seed scenarios, sign-in, privacy notice and sub-processors: no change, because none is involved.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale), accessibility (keyboard, screen reader, reduced motion) and README screenshots: no change, because nothing on screen changes.
- Changelog fragments and the release: one `fixed` fragment. CI and GitHub Actions: no workflow change; a build without Next output now fails.

## Out of scope

- Resuming a download by itself after a reload or a closed tab.

## Owner decisions

- 23 December 2026: no new or changed on-screen words.

## Removes

The empty-manifest check, which the new one covers.

## Clarifications

None needed on 23 December 2026: the issues state the expected behaviour.
