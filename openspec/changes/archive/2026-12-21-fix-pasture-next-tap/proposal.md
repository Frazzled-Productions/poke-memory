## Why

Releasing a long press outside the sprite can leave the next tap silent (#2348).

## What Changes

Limit click suppression to the original pointer gesture in the shared Pasture sprite.

## Capabilities

### Modified Capabilities

- `pokedex-and-pasture` honours the first fresh tap after a hold.

## Also touches

- Pasture and biome view share the fix. A fixed changelog fragment goes into the next patch release.
- Review and quiz screens (home), Pokédex, Stats, Journey, Settings and What's new do not use this handler.
- Guest mode (localStorage), cloud sync, Supabase migrations (both projects), superuser mode and QA-seed scenarios retain existing data and mastery rules.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale), README screenshots and accessibility (keyboard, screen reader, reduced motion) retain the same copy, layout, controls and animation.
- Push notifications, service worker (offline), sign-in, privacy notice and sub-processors, CI and GitHub Actions have no dependency on sprite input.

## Out of scope

Changes to press duration, keyboard interaction or arrival tracking.

## Owner decisions

No new decision required. The accepted tap behaviour and #2348 define the outcome.

## Removes

The baseline scenario recording a lost tap.

## Clarifications

None needed on 19 December 2026.
