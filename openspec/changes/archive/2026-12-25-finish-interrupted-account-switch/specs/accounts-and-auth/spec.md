## MODIFIED Requirements

### Requirement: The account guard isolates local data between accounts (baseline, current behaviour)

`guardAccountSwitch` SHALL do nothing when the incoming user is the owner. With no owner it SHALL record
them with `claimPending`. For anyone else, or an unreadable owner, it SHALL: archive the outgoing data;
clear the IndexedDB queue, session and grade log and the per-user localStorage keys; record the new owner;
restore their archive; and only then delete it. It SHALL stop if archiving or the first clear fails. One
switch SHALL run at a time.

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

Source: `lib/sync/guardAccountSwitch.ts:66-102`, `lib/sync/guardAccountSwitch.ts:109-177`,
`lib/storage/userArchive.ts:90-132`, `lib/storage/userArchive.ts:145-192`; tests
`lib/sync/guardAccountSwitch.test.ts:82-277`, `lib/sync/integration/account-switch.test.ts:186-247`.

### Requirement: Sign-out ends every session and keeps local data

`signOut` SHALL first stop this browser's reminders, then revoke every Better Auth session of the user,
clear the session cookie and go to `/` whatever those calls return. It SHALL NOT clear local progress,
settings or `ownerUserId`. It is reachable from `AuthButton` and from Settings. When `userId` next becomes
null, `useSignInPull` SHALL reset so that a later sign-in, even as the same user, pulls again.

#### Scenario: Sign out

- **WHEN** a signed-in player presses "Sign out"
- **THEN** the session cookie is cleared, the app navigates to `/`, and local cards stay on the device

#### Scenario: Signed in on two devices

- **WHEN** a player signed in on two devices signs out on one
- **THEN** the session on the other device is revoked too, as it was under Supabase's global sign-out

#### Scenario: Sign-out call fails

- **WHEN** Better Auth's sign-out fails
- **THEN** the app still navigates to `/`, with no error shown

Source (planned): `lib/auth/actions.ts`, `components/auth/AuthButton.tsx:61`, `app/settings/page.tsx:841`,
`lib/sync/useSignInPull.ts:38-41`; tests `e2e/auth.spec.ts`.

## ADDED Requirements

### Requirement: A switch that is cut off is finished by the next load

The guard SHALL mark a switch before it starts and again once the archive is whole, and remove the mark
last. While a mark is there, no page SHALL save or send. A load that finds one SHALL finish the switch for
whoever is signed in, or for the marked user when nobody is, without archiving again, and then reload. A
mark from before the archive was whole SHALL count as no switch.

#### Scenario: Cut after the cards were deleted

- **WHEN** the page goes away after A's cards are deleted and before B is recorded as owner
- **THEN** the next load finishes the switch, and A's archive still holds every card and queued grade

#### Scenario: Cut before B's archive is back

- **WHEN** the page goes away after B is recorded as owner and before B's archive is restored
- **THEN** the next load restores it

#### Scenario: The first account comes back instead

- **WHEN** a switch from A to B was cut off and A signs in next
- **THEN** A's cards and queued grades are restored, and B's archive stays

#### Scenario: The clear fails while finishing

- **WHEN** a resumed switch cannot delete from IndexedDB
- **THEN** nobody is signed in, nothing is saved, and the next load tries again

Source (planned): `lib/sync/guardAccountSwitch.ts`, `lib/sync/deviceOwner.ts`, `lib/auth/AuthContext.tsx`;
tests `components/auth/accountSwitch.test.tsx`.
