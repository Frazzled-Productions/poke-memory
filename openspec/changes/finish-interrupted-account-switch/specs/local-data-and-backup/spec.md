## MODIFIED Requirements

### Requirement: Restoring an archive consumes it (baseline)

`restoreUserData` SHALL look in localStorage, then IndexedDB, do nothing with no archive, and log and ignore
a blob that is not an object or has the wrong `v`. Otherwise it SHALL write each key, putting a session or
grade log IndexedDB refuses in localStorage, and dispatch `storage` events for the session and grade log.
The switch SHALL delete the archive last, and only when every key was written.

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

### Requirement: The archive is one localStorage value per user (baseline)

`archiveUserData` SHALL write one JSON blob (`v: 1`, `ls`, `idb`) under `poke-memory:user-archive:<userId>`,
holding the per-user localStorage keys, MT-banner and held-grade keys, and the IndexedDB session, grade log
and pending queue. When localStorage refuses it, it SHALL go to IndexedDB under the same key. It SHALL
report failure when a value cannot be read or the blob fits nowhere. Erasing an account SHALL delete it.

#### Scenario: Quota error

- **WHEN** the archive does not fit in localStorage
- **THEN** it is written to IndexedDB and any older one in localStorage is removed

#### Scenario: IndexedDB does not open

- **WHEN** the browser has IndexedDB and it cannot be opened twice running
- **THEN** archiving reports failure, because the cards may still be there; a browser with no IndexedDB archives localStorage alone

#### Scenario: Two devices

- **WHEN** a user archived on one device signs in on another
- **THEN** that archive is not available there, because it exists only on the first device

Evidence: `lib/storage/keys.ts:263-268`; `lib/storage/userArchive.ts:19-22`, `:52-72`, `:90-132`;
`lib/storage/userArchive.test.ts:92-167`.
