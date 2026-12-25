## RENAMED Requirements

- FROM: `### Requirement: Sign-in runs the account guard before each pull (baseline, current behaviour)`
- TO: `### Requirement: Sign-in pulls once per signed-in user`

## MODIFIED Requirements

### Requirement: Auth state in the browser (baseline, current behaviour)

`AuthProvider`, mounted in the root layout, SHALL follow the session with Better Auth's React client
(`useSession`) and expose `{ user, loading, db }`, with `user` null when there is no session. It SHALL
expose a user only after `guardAccountSwitch` has succeeded for them, and SHALL reload the page first if
the page was built from another account's data. `useAuth` SHALL throw outside the provider. A change of
session SHALL be followed by a full navigation.

#### Scenario: No credentials in the build

- **WHEN** the app is built without auth secrets, as in CI, and the session request fails
- **THEN** the app renders as a guest with `loading` false

#### Scenario: Auth event

- **WHEN** the session ends and the client refetches it
- **THEN** `user` becomes null

#### Scenario: A second account signs in on the same device

- **WHEN** user B signs in, by either door, on a device holding user A's data
- **THEN** no part of the app sees B until A's data is archived and cleared, the page reloads, and none of A's cards reach B's device copy or cloud

#### Scenario: A second tab

- **WHEN** one tab has made the switch to B and another is still open under A
- **THEN** the second tab reloads once the switch is done, and saves and sends nothing of A's meanwhile

#### Scenario: The previous account's cards cannot be cleared

- **WHEN** deleting A's cards from IndexedDB fails twice
- **THEN** `user` stays null, A's data and ownership stay, nothing is pushed, and the next load tries again

#### Scenario: Offline on load

- **WHEN** the session request fails because the device is offline
- **THEN** `user` is null and `loading` becomes false, and local data is not touched

Source (planned): `lib/auth/AuthContext.tsx`, `lib/auth/client.ts`, `app/layout.tsx`; tests
`components/auth/AuthProvider.test.tsx`.

### Requirement: Sign-in pulls once per signed-in user

`SignInPull`, mounted in the root layout, SHALL run once per change of `userId` to a new non-null
value, including a cold load. It SHALL call `pullAndMerge`, for which the account guard has already run and
recorded the owner. Only a successful pass SHALL settle a guest's claim. Reads SHALL run with a superuser
flag on; only the push-back inside `pullAndMerge` is suppressed.

#### Scenario: Re-render

- **WHEN** the component re-renders with the same `userId`
- **THEN** no second pull starts

#### Scenario: Guest signs in through the username door

- **WHEN** a guest with local cards signs in with a username
- **THEN** no picker shows, the guard clears nothing, and `pullAndMerge` merges and settles the claim

#### Scenario: Guest's first pull fails

- **WHEN** a guest signs in and `pullAndMerge` returns `error`
- **THEN** `ownerUserId` is already theirs, the claim stays pending, and the sign-in page still asks about their progress on the next arrival

Source: `components/sync/SignInPull.tsx:12-19`, `app/layout.tsx:202`, `lib/sync/useSignInPull.ts:25-53`,
`lib/sync/pullAndMerge.ts:152`, `lib/sync/pullAndMerge.ts:351`, `lib/sync/pullAndMerge.ts:620-631`; tests `components/sync/useSignInPull.test.tsx`.

### Requirement: The account guard isolates local data between accounts (baseline, current behaviour)

`guardAccountSwitch` SHALL do nothing when the incoming user is the owner. With no owner it SHALL record
them with `claimPending` and clear nothing. An unreadable owner counts as another user, for whom it SHALL:
archive them; clear the IndexedDB queue, session and grade log; wipe per-user localStorage keys; record the
new owner; clear IndexedDB again; and restore the new owner's archive. It SHALL stop if archiving or the
first clear fails, and only one switch SHALL run at a time.

#### Scenario: Two accounts on one device, second has no archive

- **WHEN** user B signs in over user A's local data and B has no archive
- **THEN** A's state is archived and removed, and sync status has B as owner with null cursors

#### Scenario: Returning account

- **WHEN** user B signs in and an archive for B exists
- **THEN** B's keys and cursors are restored and the archive is removed

#### Scenario: Archive write fails

- **WHEN** the outgoing user's data cannot be read, or fits in neither localStorage nor IndexedDB
- **THEN** nothing is cleared, the owner stays, and nobody is signed in on this device

#### Scenario: The owner signs in, resets their progress and plays on

- **WHEN** user A resets while signed in, grades cards and signs out, and B then signs in
- **THEN** those cards are archived as A's and B gets none of them

#### Scenario: Two tabs switch at the same moment

- **WHEN** two tabs run the guard for B at once
- **THEN** the second waits for the first, finds B the owner, and A's archive stays whole

#### Scenario: Device settings

- **WHEN** a switch happens
- **THEN** the superuser keys, `client-salt`, the Pokédex sort and other listed device-level keys stay

Source: `lib/sync/guardAccountSwitch.ts:66-102`, `lib/sync/guardAccountSwitch.ts:109-177`,
`lib/storage/userArchive.ts:90-132`, `lib/storage/userArchive.ts:145-192`; tests
`lib/sync/guardAccountSwitch.test.ts:82-277`, `lib/sync/integration/account-switch.test.ts:186-247`.


## ADDED Requirements

### Requirement: The sign-in page keeps a guest's claim open until it is settled

`/auth/callback-complete` SHALL go straight home only when, on arrival, this user owned the device and no
claim was pending. Every way it settles a guest's progress SHALL end the claim.

#### Scenario: The page is closed on the picker

- **WHEN** a guest signs in, leaves on the picker before a pull finishes, and arrives again
- **THEN** the picker shows again

Source (planned): `app/auth/callback-complete/page.tsx`; tests `app/auth/callback-complete/page.test.tsx`.
