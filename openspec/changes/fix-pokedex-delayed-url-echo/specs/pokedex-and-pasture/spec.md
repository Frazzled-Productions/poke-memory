## MODIFIED Requirements

### Requirement: Search filters at once and writes the URL after 150 ms (baseline)

The search box SHALL filter from local state and update the URL after a 150 ms debounce using the
latest filters and sort. The local query is seeded once and never follows external URL changes (#2291).
Filter or sort changes within 150 ms SHALL cancel the debounce and commit both in one `router.replace`.
Delayed self-navigation URL echoes SHALL NOT overwrite newer filter or sort state, while genuine
external URL changes SHALL apply. Unmounting SHALL cancel pending debounces.

#### Scenario: Clear filters after an empty search

- **WHEN** a search has no match and the player follows the link to `/pokedex`
- **THEN** the URL is clean, the local query remains and the grid stays empty

#### Scenario: Typing

- **WHEN** the player types `bul`
- **THEN** tiles narrow immediately and `q=bul` reaches the URL after the debounce

#### Scenario: Chip tapped inside the debounce

- **WHEN** the player types `bul` and toggles a type, generation, alternate-forms, mastery, or sort control within 150 ms
- **THEN** the pending debounce timer is cancelled, `router.replace` runs once with both `q=bul` and the new filter or sort, and no stale timer fires afterwards

#### Scenario: Delayed self-navigation echo arrives after newer filter or sort changes

- **WHEN** `q=b` fires, the player types `bu`, selects Fire, types `bul`, and the delayed `q=b` router rerender arrives before the debounce fires
- **THEN** the stale `q=b` self-echo is ignored and the next debounced `router.replace` preserves `type=fire` alongside `q=bul`

#### Scenario: Genuine external URL change after self-navigations settle

- **WHEN** a browser back/forward navigation or external link updates `searchParams` to a URL that is not an in-flight self-navigation echo
- **THEN** the new external filters and sort apply while preserving the typed local query

#### Scenario: Repeated emitted URLs settle on coalesced final delivery

- **WHEN** the player emits `gen=1`, `gen=2`, `gen=1` and the router coalesces and delivers only the final `gen=1`, followed by a genuine external navigation to `gen=2` and typing `bul`
- **THEN** the final `gen=1` clears the entire pending self-navigation queue, the genuine `gen=2` navigation applies, and the debounced URL writes `/pokedex?q=bul&gen=2`

#### Scenario: Ordered echoes with a repeated earlier URL before a newer target

- **WHEN** the player emits `gen=1`, `gen=2`, `gen=1`, `gen=3` and the router delivers all four echoes in order
- **THEN** each echo consumes only its earliest matching pending entry and none overwrites `gen=3`

#### Scenario: Page left inside the debounce

- **WHEN** the component unmounts within 150 ms of typing `bul`
- **THEN** the pending debounce timer is cancelled and `router.replace` is not called

#### Scenario: Seeded interleaved search, filter, and unmount sequences

- **WHEN** 300 deterministic seeded sequences interleave search typing, filter/sort actions, delayed/coalesced self-navigation echoes, genuine external URL updates, clock advances, and unmounts in `reducePokedexUrlState`
- **THEN** stale self-echoes never clobber newer filter or sort state, genuine external changes apply cleanly, every emitted URL matches the latest oracle state, and zero navigations occur after unmount
