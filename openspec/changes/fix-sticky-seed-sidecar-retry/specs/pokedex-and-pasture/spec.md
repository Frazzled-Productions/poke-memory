## MODIFIED Requirements

### Requirement: Seed loading (baseline)

Seed data SHALL be fetched at runtime by one shared pair of requests, cached on success. Any failure
(fetch, parse, sync throw, or `buildSeed` throw) SHALL reject and clear in-flight state so a retry
runs, surfacing through `SeedProvider` (`error` + `retry()`) to Practice, Pokédex, Pasture, and biome
views via `<SeedLoadError>`. Name and flavour sidecars SHALL fail softly to empty without caching the
failure, so later calls retry and recover.

#### Scenario: Offline first load

- **WHEN** the fetch fails
- **THEN** `error` is set, `seed` stays null and `retry()` tries again

#### Scenario: Locale sidecar fails

- **WHEN** the names or flavour file errors
- **THEN** the failing call returns an empty map without caching it, and a later call fetches again and populates the cache on success

#### Scenario: Seed build throws

- **WHEN** the files load but `buildSeed` throws
- **THEN** `loadSeed` rejects and clears the in-flight promise, so the next call fetches again and recovers when valid data is returned

#### Scenario: Loader throws synchronously

- **WHEN** the underlying loader throws synchronously before returning a promise
- **THEN** the call rejects (or returns the soft fallback) and clears in-flight state, so the next call retries and succeeds
