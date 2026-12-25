## MODIFIED Requirements

### Requirement: A confirmed account switch archives, clears and restores (baseline)

`guardAccountSwitch` SHALL clear nothing when no owner is recorded or the incoming user is the owner. For a
different user it SHALL, in order: archive the outgoing user; delete the IndexedDB pending queue, session
and grade log; wipe per-user localStorage keys, including settings; write a fresh sync status; and restore
any archive of the incoming user. Reads and deletes get two tries. Device-level keys SHALL stay.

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

### Requirement: The archive is one localStorage value per user (baseline)

`archiveUserData` SHALL write one JSON blob (`v: 1`, `ls`, `idb`) under `poke-memory:user-archive:<userId>`,
holding the per-user localStorage keys, MT-banner and held-grade keys, and the IndexedDB session, grade log
and pending queue. When localStorage refuses it, it SHALL go to IndexedDB under the same key. It SHALL
report failure when a value cannot be read or the blob fits nowhere. Erasing an account SHALL delete it.

#### Scenario: Quota error

- **WHEN** the archive does not fit in localStorage
- **THEN** it is written to IndexedDB and any older one in localStorage is removed

#### Scenario: Two devices

- **WHEN** a user archived on one device signs in on another
- **THEN** that archive is not available there, because it exists only on the first device

Evidence: `lib/storage/keys.ts:263-268`; `lib/storage/userArchive.ts:19-22`, `:52-72`, `:90-132`;
`lib/storage/userArchive.test.ts:92-167`.

### Requirement: Restoring an archive consumes it (baseline)

`restoreUserData` SHALL look in localStorage, then IndexedDB, do nothing with no archive, and log and ignore
a blob that is not an object or has the wrong `v`. Otherwise it SHALL write each key, putting a session or
grade log IndexedDB refuses in localStorage, dispatch `storage` events for the session and grade log, and
remove the archive only when every key was written.

#### Scenario: Returning user

- **WHEN** a user with an archive signs back in
- **THEN** their keys are restored, the archive is gone and subscribers are told

#### Scenario: A key does not fit

- **WHEN** one key cannot be written
- **THEN** the others are restored and the archive stays

#### Scenario: Wrong version tag

- **WHEN** the blob's `v` is not 1
- **THEN** a warning is logged and the blob stays where it is

Evidence: `lib/storage/userArchive.ts:145-192`; `lib/storage/userArchive.test.ts:183-253`.

### Requirement: A local reset clears progress but keeps the settings keys and archives (baseline)

`clearLocalProgress` SHALL remove every localStorage key starting `poke-memory:` except those starting
`poke-memory:settings:` or `poke-memory:user-archive:`, and SHALL delete the IndexedDB review session,
grade log, migration flag and pending-grade queue. A localStorage error SHALL NOT stop those deletes. It
SHALL then dispatch same-tab `storage` events. When someone signed in resets, it SHALL keep the recorded
owner. It does not touch the cloud or `offline-pack`.

#### Scenario: Shared device

- **WHEN** a reset runs and another account's archive is on the device
- **THEN** that archive remains

#### Scenario: Who owns what comes next

- **WHEN** a signed-in user resets, or a pull applies their reset from another device
- **THEN** the device is still theirs; after a guest's reset it is nobody's

#### Scenario: Device-level keys go too

- **WHEN** a reset runs with the superuser unlock and a remembered Settings section stored
- **THEN** both are removed, because only the two prefixes are spared

#### Scenario: Offline download

- **WHEN** a reset runs after an offline download
- **THEN** the download date and manifest keys are removed and the files stay in `offline-pack`

#### Scenario: Reset after an IndexedDB failure

- **WHEN** a reset runs on a page where IndexedDB has turned off, and the page reloads
- **THEN** the IndexedDB session is still there (run against fake-indexeddb, recorded in #2337)

#### Scenario: Open pages update

- **WHEN** a reset finishes with Stats or Pasture subscribed
- **THEN** they receive `storage` events for both keys and show the empty state without a reload

#### Scenario: Queued grades at a reset

- **WHEN** a reset runs with grades in the pending-grade queue
- **THEN** the queue is in neither localStorage nor IndexedDB

#### Scenario: App closed with a sync tag still registered

- **WHEN** Background Sync fires after a reset
- **THEN** the service worker finds an empty queue and sends nothing

Looks wrong (#2337): the deletes do nothing while IndexedDB is off, and the data returns on reload.

Evidence: `lib/storage/reset.ts:22-75`; `lib/storage/keys.ts:43`, `:135`, `:147`; `app/sw.ts:544`, `:678`;
`lib/storage/reset.test.ts:143`, `:161`, `:181`, `:233`.
