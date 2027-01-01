## MODIFIED Requirements

### Requirement: Grid lists one tile per species (baseline)

The Pokédex page SHALL show one tile per default form, wait for the seed before reading the session,
reload when the session storage key changes, and surface an accessible error panel with a retry button
when the seed load fails. Without a saved session it SHALL build a fresh one.

#### Scenario: Alternate forms are not tiles

- **WHEN** the seed holds Raichu and Alolan Raichu
- **THEN** the grid shows one Raichu tile and the header total counts default forms only

#### Scenario: Seed not loaded

- **WHEN** the page renders before the seed resolves
- **THEN** it shows the loading skeleton and the header placeholder

#### Scenario: Seed fails to load

- **WHEN** the seed load rejects
- **THEN** the page hides the skeleton and shows an accessible error message with a retry button in the active locale

### Requirement: Pasture page load and empty state (baseline)

The page SHALL render nothing while loading normally, and SHALL show the title with an accessible error
panel and retry button when the seed load fails. It SHALL hydrate saved cards with every card type
disabled, saving only if healed. With nothing mastered it SHALL show the title, explanation, hint and
Next arrivals, with no search bar. With mastery the title SHALL show the count, alternate forms included.

#### Scenario: First visit with no mastery

- **WHEN** the player has mastered nothing
- **THEN** the empty message and the arrivals strip show

#### Scenario: Storage key changes

- **WHEN** a sync pull or reset changes the session
- **THEN** the page reloads it without navigation

#### Scenario: Seed fails to load

- **WHEN** the seed load rejects
- **THEN** the page shows the Pasture heading and an accessible error message with a retry button instead of staying blank

### Requirement: Biome view (baseline)

`/pasture/<habitat>` SHALL show one zone with stats and a back button, return not found for an unknown
habitat, render nothing while loading normally, and show the biome heading with an accessible error
panel and retry button when the seed load fails. In portrait it SHALL rotate 90 degrees, and in
landscape not at all. Back SHALL go to `/pasture` when there is no history. Tapping an arrival here
SHALL not clear its sparkle. The heading uses the English zone label: #2298.

#### Scenario: Direct link

- **WHEN** the page was opened with no history and back is pressed
- **THEN** the player lands on `/pasture`

#### Scenario: Empty habitat

- **WHEN** the player opens a habitat with no mastered species in the active language
- **THEN** the page SHALL show the heading, stats and an empty message in place of the zone

#### Scenario: Device rotates

- **WHEN** portrait turns to landscape
- **THEN** the rotation is removed without a reload

#### Scenario: Superuser flag on

- **WHEN** `pretendAllMastered` is on
- **THEN** cards come from the seed and do not sparkle

#### Scenario: Seed fails to load

- **WHEN** the seed load rejects for a valid habitat
- **THEN** the page shows the biome heading and an accessible error message with a retry button instead of staying blank

### Requirement: Seed loading (baseline)

Seed data SHALL be fetched at runtime by one shared pair of requests, cached on success. A fetch or
parse failure SHALL reject with a description, clear the in-flight state so a retry can run, and
surface through `SeedProvider` as `error` with `retry()`, consumed by Practice, Pokédex, Pasture, and
the Pasture biome view via `<SeedLoadError>`. A `buildSeed` throw does not clear that state: #2350.
Sidecars for names and flavour SHALL fail softly to empty, cached until a reload: #2350.

#### Scenario: Offline first load

- **WHEN** the fetch fails
- **THEN** `error` is set, `seed` stays null and `retry()` tries again

#### Scenario: Locale sidecar fails

- **WHEN** the names file errors
- **THEN** English names are used, no error shows and no later call fetches again

#### Scenario: Seed build throws

- **WHEN** the files load but `buildSeed` throws
- **THEN** `loadSeed` rejects, and the next call rejects the same way with no new fetch (#2350)
