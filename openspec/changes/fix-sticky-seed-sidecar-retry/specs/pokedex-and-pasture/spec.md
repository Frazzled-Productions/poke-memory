## MODIFIED Requirements

### Requirement: Seed loading (baseline)

Seed data SHALL be fetched at runtime by one shared pair of requests, cached on success. Any failure
(fetch, parse, or `buildSeed` throw) SHALL reject and clear the in-flight state so a retry can run,
surfacing through `SeedProvider` as `error` with `retry()`. Sidecars for locale names and flavour text
SHALL fail softly to an empty map for that call without caching the failure, so later calls retry and
recover.

#### Scenario: Offline first load

- **WHEN** the fetch fails
- **THEN** `error` is set, `seed` stays null and `retry()` tries again

#### Scenario: Locale sidecar fails

- **WHEN** the names or flavour file errors
- **THEN** the failing call returns an empty map without caching it, and a later call fetches again and populates the cache on success

#### Scenario: Seed build throws

- **WHEN** the files load but `buildSeed` throws
- **THEN** `loadSeed` rejects and clears the in-flight promise, so the next call fetches again and recovers when valid data is returned
