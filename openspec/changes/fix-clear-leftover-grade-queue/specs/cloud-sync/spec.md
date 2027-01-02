## MODIFIED Requirements

### Requirement: Switching account on a device (baseline)

Before the app is given the new user, `guardAccountSwitch` SHALL compare `ownerUserId` with them. Equal does
nothing; null clears any orphaned IndexedDB pending-grade queue (failing closed if that clear fails) and
records them as owner while leaving guest data intact. On a different user it SHALL archive the outgoing
state, clear its local data, stamp fresh cursors, and restore the incoming user's archive. If archiving or
clearing fails, no pull or push SHALL run.

#### Scenario: Guest signs in
- **WHEN** `ownerUserId` is null
- **THEN** the guard clears any orphaned IndexedDB pending-grade queue, leaves guest session and settings untouched, and records them as owner with the claim pending

#### Scenario: Returning user on a shared device
- **WHEN** user A signs in after user B, and A has an archive
- **THEN** B is archived, A's data and cursors are restored, and the pull continues from them

#### Scenario: Grades of the previous user still queued
- **WHEN** user B signs in while user A's grades wait in the pending queue
- **THEN** they are archived with A and never pushed as B

#### Scenario: Archive fails
- **WHEN** `archiveUserData` fails
- **THEN** a warning is logged, nothing is cleared, and nothing is pulled or pushed for the new user
