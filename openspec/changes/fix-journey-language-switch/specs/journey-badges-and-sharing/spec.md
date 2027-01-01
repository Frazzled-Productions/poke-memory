## MODIFIED Requirements

### Requirement: Journey page load order (baseline)

The Journey page SHALL wait for the seed, then read settings, session (saving healed cards), streak
and grade log before committing local state, showing a skeleton until ready. It SHALL re-run on
session, flag, client, user, seed, or Journey settings changes, cancelling stale loads, ignoring
self-emitted badge saves, and hiding stale progress from locale change through local reads and
delayed cloud pulls. Metadata SHALL title the route "Journey - Poké Memory".

#### Scenario: Seed not ready

- **WHEN** the seed is still null
- **THEN** nothing loads and the page shows only its heading and the skeleton

#### Scenario: Saved session needs healing

- **WHEN** `hydrateSession` reports `anyHealed`
- **THEN** the healed cards are saved before the page uses them

#### Scenario: Language switched on the page

- **WHEN** the player switches language in the status bar while on Journey
- **THEN** the status bar, language breakdown, Pokémon names, mastery snapshot, collection timeline, close-to-mastery list, next-badge hint, and records all update live to the selected language without remounting the page

#### Scenario: Delayed grade-log read or cloud pull after language switch

- **WHEN** the player switches language after initial load while `loadSession`, `loadGradeLog`, or `pullSession` is still in flight
- **THEN** stale progress sections are hidden behind the loading skeleton from the instant the locale changes through `loadSession` and `loadGradeLog` so newly switched Pokémon names never render on stale progress, and while `pullSession` is pending the deferred timeline, evolution wall, and close-to-mastery list remain hidden behind their per-section skeletons until the pull settles
