## Why
A sibling preview origin can submit cookie-bearing writes. Unbounded inputs can exhaust Worker memory and navigation URLs can expose private parameters.

## What Changes
Bound JSON writes, enforce origin and browser policies, throttle account actions, sanitise diagnostics and refresh vulnerable dependencies.

## Capabilities
### Modified Capabilities
- hosting-and-data
- accounts-and-auth
- push-notifications
- feedback-and-operator-tools

## Also touches
Cloud sync and push rotation gain request limits. Sign-in gains throttling. Stats badge requests use a canonical URL. A security fragment ships with the normal patch release.
No change to review or quiz screens, Pokédex, Pasture, Stats UI, Journey, Settings, What's new, guest storage, superuser or QA seeds, locales (en, ja, zh-Hans, zh-Hant, pseudo), offline service worker, accessibility or README screenshots because the controls are server-side or validate existing data.
The real-auth CI job supplies its own random rate-limit salt because Wrangler uses production settings locally.
No migrations, new sub-processors or privacy notice changes because storage and data collection stay within existing contracts.

## Out of scope
Export changes, UI work and performance changes belong outside the assigned paths. No additional owner decisions required.
