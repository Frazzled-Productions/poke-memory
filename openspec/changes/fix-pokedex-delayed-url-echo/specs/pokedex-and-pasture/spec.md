## MODIFIED Requirements

### Requirement: Search filters at once and writes the URL after 150 ms (baseline)

The search box SHALL filter from local state and update the URL after a 150 ms debounce using the
latest filters and sort, keeping the local query independent of external URL changes (#2291).
Filter or sort changes within 150 ms SHALL cancel the debounce and commit both in one `router.replace`.
Delayed self-navigation echoes SHALL NOT overwrite newer filter or sort state, ambiguous repeat
writes SHALL be serialised, genuine external updates SHALL apply, and unmounting SHALL cancel debounces.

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

#### Scenario: Browser Back or external history write collides with an in-flight self-navigation

- **WHEN** the player selects `gen=1` then `gen=2` before either `router.replace` echoes, and a browser Back (`popstate`) or external `history.pushState(null, "", "/pokedex?gen=1")` / `history.replaceState` navigates to `/pokedex?gen=1` while `[gen=1, gen=2]` are pending, followed by typing `bul`
- **THEN** the external restore clears the superseded pending self-navigations, commits `gen=1` rather than misclassifying it as a self-echo, and the debounced URL writes `/pokedex?q=bul&gen=1`

#### Scenario: Genuine external URL change after self-navigations settle

- **WHEN** a browser back/forward navigation or external link updates `searchParams` to a URL that is not an in-flight self-navigation echo
- **THEN** the new external filters and sort apply while preserving the typed local query

#### Scenario: Repeated writes are serialised and settle before genuine Back navigation

- **WHEN** the player selects `gen=1`, `gen=2`, `gen=1` before echoes arrive, the router settles the serialised writes, and a genuine Back navigation to `gen=2` arrives followed by typing `bul`
- **THEN** the repeat `gen=1` write is deferred until the conflicting in-flight entry drains, flushes cleanly to settle at `gen=1`, the genuine `gen=2` Back navigation applies, and the debounced URL writes `/pokedex?q=bul&gen=2`

#### Scenario: Repeated writes do not drain the queue prematurely before a type toggle

- **WHEN** the player selects `gen=1`, `gen=2`, `gen=1` and the router delivers the first `gen=1` before the player toggles Fire and delayed `gen=2` arrives (or selects `gen=1`, `gen=2`, `gen=1`, `gen=2`, skips the first `gen=1`, delivers `gen=2`, and toggles Fire), followed by typing `bul`
- **THEN** no duplicate URL enters the in-flight queue, delayed echoes never overwrite `type=fire`, and the debounced URL preserves `type=fire` alongside `q=bul` and the active generation

#### Scenario: Page left inside the debounce

- **WHEN** the component unmounts within 150 ms of typing `bul`
- **THEN** the pending debounce timer is cancelled and `router.replace` is not called

#### Scenario: Seeded interleaved search, filter, and unmount sequences

- **WHEN** deterministic seeded sequences interleave search typing, filter/sort actions, delayed/coalesced self-navigation echoes with independent delivery indices, genuine external URL updates, clock advances, and unmounts in `reducePokedexUrlState`
- **THEN** `pendingSelfUrls` stays strictly unique, stale self-echoes never clobber newer filter or sort state, genuine external changes apply cleanly, deferred writes flush on drain, and zero navigations occur after unmount
