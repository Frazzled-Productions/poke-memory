## MODIFIED Requirements

### Requirement: Journey page load order (baseline)

The Journey page SHALL wait for the seed, then read settings, session (saving healed cards), streak
and grade log before committing local state, showing a skeleton until snapshot and streak exist. It
SHALL re-run on session, flag, data client, user, seed, or Journey-relevant settings changes
(cancelling stale loads, ignoring self-emitted badge saves, and hiding stale deferred sections while
a cloud pull runs). Metadata SHALL title the route "Journey - Poké Memory".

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

- **WHEN** the player switches language after initial load while `loadGradeLog` or `pullSession` is still in flight
- **THEN** locale and cards do not commit ahead of `loadGradeLog`, and while `pullSession` is pending the stale timeline, evolution wall, and close-to-mastery list are hidden behind their per-section skeletons until the pull settles
