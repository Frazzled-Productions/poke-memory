## Why
What's New sends readers to the former repository owner (#2321).

## What Changes
Point generated issue references at Frazzled-Productions. Keep the visible text and tab behaviour.

## Capabilities
### Modified Capabilities
- `pwa-and-whats-new` changes the issue URL in Bullet formatting.

## Impact
Only BulletText and its link assertion change at runtime and in tests.

## Also touches
What's New changes only the destination. No changes to review or quiz screens, Pokédex, Pasture, Stats, Journey, Settings, guest localStorage, cloud sync, Supabase migrations in either project, superuser mode, QA seeds, locales (en, ja, zh-Hans, zh-Hant, pseudo-locale), push notifications, offline service worker, sign-in, privacy notice, sub-processors or accessibility (keyboard and screen readers). The anchor keeps its label and attributes apart from href and reads no player state.
