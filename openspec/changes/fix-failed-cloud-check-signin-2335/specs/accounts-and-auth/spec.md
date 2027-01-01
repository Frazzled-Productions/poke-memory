## MODIFIED Requirements

### Requirement: Callback-complete sorts the first arrival by what data exists (baseline, current behaviour)

`/auth/callback-complete` SHALL wait for auth and the seed, send a missing user or client to `/`, and compare local reviewed cards with cloud rows. It is reached only via OAuth; the username door goes straight to `/`. With neither side holding data it SHALL stamp `ownerUserId` and go to `/`. A failed `hasCloudData` read or failed `pullSession` SHALL show "Could not reach the cloud" with Retry without pushing or stamping `ownerUserId`.

#### Scenario: New user, nothing anywhere

- **WHEN** there are no local reviewed cards and no cloud rows
- **THEN** `ownerUserId` is set to the user and the app goes to `/`

#### Scenario: First cloud read fails

- **WHEN** the `card_reviews` count query returns an error, throws, or yields anything other than a non-negative safe integer count (for example `null`, `-1`, `0.5`, `1.5`, `NaN`, `Infinity`, or an unsafe integer)
- **THEN** `hasCloudData` returns `null`, "Could not reach the cloud" with Retry shows, nothing is pushed, `ownerUserId` is not stamped, and Retry runs the check again

#### Scenario: Full pull fails

- **WHEN** `hasCloudData` returns true and `pullSession` returns null
- **THEN** the error screen shows, and Retry runs the check again
