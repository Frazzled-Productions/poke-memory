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

- **WHEN** one tab has made the switch to B and another, opened under A, sees B's session
- **THEN** the second tab reloads before it shows B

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
value, including a cold load. It SHALL call `pullAndMerge`, for which the account guard has already run, and which
SHALL write the incoming user as `ownerUserId` only at the end of a successful pass; a failed pull or
save leaves `ownerUserId` as it was. Reads SHALL run with a superuser
flag on; only the push-back inside `pullAndMerge` is suppressed.

#### Scenario: Re-render

- **WHEN** the component re-renders with the same `userId`
- **THEN** no second pull starts

#### Scenario: Guest signs in through the username door

- **WHEN** a guest with local cards signs in with a username
- **THEN** no picker shows, the guard does nothing, and `pullAndMerge` merges and sets `ownerUserId`

#### Scenario: Guest's first pull fails

- **WHEN** a guest signs in and `pullAndMerge` returns `error`
- **THEN** `ownerUserId` stays null

Source: `components/sync/SignInPull.tsx:12-19`, `app/layout.tsx:202`, `lib/sync/useSignInPull.ts:25-53`,
`lib/sync/pullAndMerge.ts:152`, `lib/sync/pullAndMerge.ts:351`, `lib/sync/pullAndMerge.ts:620-631`; tests `components/sync/useSignInPull.test.tsx`.

### Requirement: The account guard isolates local data between accounts (baseline, current behaviour)

`guardAccountSwitch` SHALL do nothing when `ownerUserId` is null or equals the incoming user. For a
different user it SHALL, in order: archive the outgoing user under
`poke-memory:user-archive:<id>`; clear the IndexedDB pending-grade queue, review session and grade
log; wipe per-user localStorage keys; restore the incoming user's archive if any; and write a fresh
sync status unless the restore set the incoming user as owner. If the clear fails it SHALL stop there.

#### Scenario: Two accounts on one device, second has no archive

- **WHEN** user B signs in over user A's local data and B has no archive
- **THEN** A's state is archived and removed, and sync status has B as owner with null cursors

#### Scenario: Returning account

- **WHEN** user B signs in and an archive for B exists
- **THEN** B's keys and cursors are restored and the archive is removed

#### Scenario: Archive write fails

- **WHEN** archiving the outgoing user throws
- **THEN** the guard continues and still wipes local state and sets the incoming owner

#### Scenario: Device settings

- **WHEN** a switch happens
- **THEN** the superuser keys, `client-salt`, the Pokédex sort and other listed device-level keys stay

Source: `lib/sync/guardAccountSwitch.ts:66-102`, `lib/sync/guardAccountSwitch.ts:109-177`,
`lib/storage/userArchive.ts:90-132`, `lib/storage/userArchive.ts:145-192`; tests
`lib/sync/guardAccountSwitch.test.ts:82-277`, `lib/sync/integration/account-switch.test.ts:186-247`.

