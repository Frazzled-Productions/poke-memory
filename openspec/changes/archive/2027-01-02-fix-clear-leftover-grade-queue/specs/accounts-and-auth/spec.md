## MODIFIED Requirements

### Requirement: The account guard isolates local data between accounts (baseline, current behaviour)

`guardAccountSwitch` SHALL do nothing when the incoming user is the owner. With no owner it SHALL clear
any orphaned IndexedDB pending-grade queue (failing closed if that clear fails) before recording them with
`claimPending`, leaving guest data untouched. For anyone else, or an unreadable owner, it SHALL archive,
clear per-user IndexedDB and localStorage keys, record the new owner, restore their archive, and delete it.
One switch SHALL run at a time.

#### Scenario: Two accounts on one device, second has no archive
- **WHEN** user B signs in over user A's local data and B has no archive
- **THEN** A's state is archived and removed, and sync status has B as owner with null cursors

#### Scenario: Returning account
- **WHEN** user B signs in and an archive for B exists
- **THEN** B's keys and cursors are restored and the archive is removed

#### Scenario: Archive write fails
- **WHEN** the outgoing user's data cannot be read, IndexedDB does not open, or it fits in neither localStorage nor IndexedDB
- **THEN** nothing is cleared, the owner stays, and nobody is signed in on this device

#### Scenario: The owner signs in, resets their progress and plays on
- **WHEN** user A resets while signed in, grades cards and signs out, and B then signs in
- **THEN** those cards are archived as A's and B gets none of them

#### Scenario: Two tabs switch at the same moment
- **WHEN** two tabs run the guard for B at once
- **THEN** the second waits for the first, finds B the owner, and A's archive stays whole

#### Scenario: An ordinary load beside a hung tab
- **WHEN** the owner loads the app while another tab holds the switch lock and no switch is under way
- **THEN** they are signed in without waiting for it

#### Scenario: Device settings
- **WHEN** a switch happens
- **THEN** the superuser keys, `client-salt`, the Pokédex sort and other listed device-level keys stay

#### Scenario: Null owner with an orphaned IndexedDB queue
- **WHEN** a user signs in on a device with null owner and a leftover IndexedDB pending-grade queue
- **THEN** the guard clears the IndexedDB queue before recording the owner, or refuses sign-in if clearing fails
