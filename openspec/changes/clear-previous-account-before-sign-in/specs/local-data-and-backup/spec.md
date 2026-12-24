## MODIFIED Requirements

### Requirement: A confirmed account switch archives, clears and restores (baseline)

`guardAccountSwitch` SHALL do nothing when no owner is recorded or the incoming user is the owner. For a different user it SHALL, in order: archive the outgoing user;
delete the IndexedDB pending queue, session and grade log; wipe per-user localStorage keys, including
settings; restore any archive of the incoming user; and write a fresh sync status when the restored one
does not belong to them. Reads and deletes get two tries. Device-level keys listed in the wipe SHALL stay.

#### Scenario: Guest then sign-in

- **WHEN** a guest signs in and no owner is recorded
- **THEN** nothing is archived or cleared

#### Scenario: Different user signs in

- **WHEN** user B signs in over user A's local data
- **THEN** A's data is in A's archive and the IndexedDB session and grade log are gone before B's archive is restored

#### Scenario: One read or delete fails

- **WHEN** a single IndexedDB read or delete fails during the switch
- **THEN** A's cards are still archived and still deleted

Evidence: `lib/sync/guardAccountSwitch.ts:66-102`, `:109-174`; `lib/storage/userArchive.ts:199-201`,
`:225-238`; `lib/storage/userArchive.test.ts:265`, `:274-292`.

