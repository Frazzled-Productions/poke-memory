## RENAMED Requirements

- FROM: `### Requirement: Sign-in choices and the superuser exit skip the device-local rule (baseline, current behaviour)`
- TO: `### Requirement: Sign-in choices and the superuser exit keep the device-local rule`
- FROM: `### Requirement: Restore from cloud saves the raw cloud blob (baseline, current behaviour)`
- TO: `### Requirement: Restore from cloud keeps the device-local rule`

## MODIFIED Requirements

### Requirement: Sign-in choices and the superuser exit keep the device-local rule

`appVisitCount` and `activePokemonNameLocale` SHALL NOT cross at Keep local, Keep cloud, a new device's
first sign-in or the superuser exit. Except at the exit, which takes the cloud's languages as they are,
the learning languages SHALL be merged as a pull merges them, but a language enrolled on the chosen side
SHALL stay even if the other side removed it. The active language SHALL fall back to English when no
longer enrolled.

#### Scenario: Keep local

- **WHEN** a player with local and cloud cards chooses Keep local
- **THEN** the push holds neither device-only key, and the cloud's removed languages are kept unless this device is learning them

#### Scenario: Keep local when the cloud's settings could not be read

- **WHEN** the cloud's settings are missing or failed to load
- **THEN** the language lists are left out of the push, so the next pull merges them

#### Scenario: Keep cloud

- **WHEN** the player chooses Keep cloud and the blob holds another device's `appVisitCount`, or none
- **THEN** this device's own count and active language stay

#### Scenario: First sign-in on a fresh browser

- **WHEN** a Japanese learner signs in on a browser with no settings of its own
- **THEN** Japanese is enrolled and its cards are there, but the active language is English until the player picks another

#### Scenario: Superuser exit

- **WHEN** the last flag goes off for a signed-in player
- **THEN** the cloud's settings replace the local ones except the device-only and favourite keys

#### Scenario: Settings from before several languages could be learned

- **WHEN** the blob holds only `pokemonNameLocale: "ja"`
- **THEN** Japanese is enrolled on this device

Source: `lib/sync/replaceLocal.ts`, `lib/superuser/SuperuserContext.tsx`, `lib/sync/replaceLocal.invariant.test.ts`, `components/sync/replaceLocalFlows.test.tsx`.

### Requirement: Restore from cloud keeps the device-local rule

The action SHALL ask for confirmation, show only when signed in with no superuser flag on, and replace
cards in every language, streak, grade log and settings from the cloud, as Keep cloud does, including the
timezone, date format and push hour. If the cards or settings cannot be saved it SHALL show its error and
change nothing, sync cursors included.

#### Scenario: Blob without device-local keys

- **WHEN** the player restores and the cloud blob has no `appVisitCount`
- **THEN** this device's own count stays

#### Scenario: Reminder hour

- **WHEN** the cloud holds a push hour that differs from this device's
- **THEN** this device takes the cloud's

#### Scenario: Storage full

- **WHEN** the cards or the settings cannot be saved
- **THEN** cards, settings, streak and sync cursors are as they were

Source: `components/settings/ForcePullSection.tsx`, `lib/sync/replaceLocal.ts`, `components/sync/replaceLocalFlows.test.tsx`.
