## MODIFIED Requirements

### Requirement: Search filters at once and writes the URL after 150 ms (baseline)

The search box SHALL filter from local state on every keystroke and update the URL after a 150 ms
debounce using the latest filters and sort. The local value is seeded once and never follows external URL
changes afterwards (#2291). Any filter or sort change within 150 ms SHALL cancel the pending debounce and
commit both the latest query and the new filter or sort in one `router.replace`. Unmounting SHALL cancel
any pending debounce so no `router.replace` fires after leaving the page.

#### Scenario: Clear filters after an empty search

- **WHEN** a search has no match and the player follows the link to `/pokedex`
- **THEN** the URL is clean, the local query remains and the grid stays empty

#### Scenario: Typing

- **WHEN** the player types `bul`
- **THEN** tiles narrow immediately and `q=bul` reaches the URL after the debounce

#### Scenario: Chip tapped inside the debounce

- **WHEN** the player types `bul` and toggles a type, generation, alternate-forms, mastery, or sort control within 150 ms
- **THEN** the pending debounce timer is cancelled, `router.replace` runs once with both `q=bul` and the new filter or sort, and no stale timer fires afterwards

#### Scenario: Page left inside the debounce

- **WHEN** the component unmounts within 150 ms of typing `bul`
- **THEN** the pending debounce timer is cancelled and `router.replace` is not called

#### Scenario: Seeded interleaved search, filter, and unmount sequences

- **WHEN** 300 deterministic seeded sequences interleave search typing, filter/sort actions, external URL updates, clock advances, and unmounts in `reducePokedexUrlState`
- **THEN** every emitted URL matches the latest oracle state, no stale debounce overwrites a newer filter or sort, and zero navigations occur after unmount

Source: `lib/pokedex/urlState.ts`, `components/pokedex/PokedexFiltered.tsx`, `components/pokedex/PokedexFiltered.test.tsx`, `lib/pokedex/urlState.invariant.test.ts`.
