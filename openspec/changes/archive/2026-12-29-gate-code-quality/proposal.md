## Why

Existing duplication and dead code make a zero-debt gate impractical. A count alone lets one new finding replace another.

## What Changes

Run shared jscpd and Knip checks on pull requests. Record existing debt and reject new findings by identity.

## Capabilities

### New Capabilities

- code-quality-checks covers duplication and dead code in CI.

## Also touches

CI and GitHub Actions gain two checks. A changelog fragment records them for the next patch release.
No change to review and quiz screens (home), Pokédex, Pasture, Stats, Journey, Settings, What's new, guest localStorage, cloud sync, Supabase migrations (both projects), superuser mode, QA-seed scenarios, locales (en, ja, zh-Hans, zh-Hant, pseudo-locale), push notifications, offline service worker, sign-in, privacy notice, sub-processors, keyboard, screen reader, reduced motion or README screenshots because only CI runs the scans.

## Out of scope

Removing existing debt and changing branch protection.

## Owner decisions

29 December 2026. Adopt both shared workflows with blocking checks for new debt (#2514).

## Removes

Nothing, because both checks are new.

## Clarifications

No further questions.
