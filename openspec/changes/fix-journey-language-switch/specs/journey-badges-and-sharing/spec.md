## MODIFIED Requirements

### Requirement: Journey page load order (baseline)

The Journey page SHALL wait for the seed, then read settings, load the saved session or build a fresh
one, persist any healed cards, read streak and grade log, and show a loading skeleton until both the
mastery snapshot and current streak exist. The load SHALL re-run when the session, any-flag state,
data client, user, seed, or Journey-relevant settings change (cancelling stale in-flight loads and
ignoring self-emitted badge saves). Metadata SHALL title the route "Journey - Poké Memory".

#### Scenario: Seed not ready

- **WHEN** the seed is still null
- **THEN** nothing loads and the page shows only its heading and the skeleton

#### Scenario: Saved session needs healing

- **WHEN** `hydrateSession` reports `anyHealed`
- **THEN** the healed cards are saved before the page uses them

#### Scenario: Language switched on the page

- **WHEN** the player switches language in the status bar while on Journey
- **THEN** the status bar, language breakdown, Pokémon names, mastery snapshot, collection timeline, close-to-mastery list, next-badge hint, and records all update live to the selected language without remounting the page
