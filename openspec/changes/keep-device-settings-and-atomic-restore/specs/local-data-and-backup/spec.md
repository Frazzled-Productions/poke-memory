## ADDED Requirements

### Requirement: A failed read never passes for an empty device

Sign-in, a background pull and a replacement save SHALL NOT treat this device as empty when its session
could not be read, or when IndexedDB is off and holds reviewed cards the localStorage copy lacks. They
SHALL change nothing: sign-in shows its error, the pull ends as an error, and the save is refused.
Sign-in and a refused save SHALL turn IndexedDB back on for the next try; a pull SHALL NOT, because
Practice may be showing a session built without it.

#### Scenario: One read fails during a signed-in restore

- **WHEN** the session read fails once, then the player restores again
- **THEN** the first try changes nothing, and the second keeps this device's cards, pushed or not

#### Scenario: Practice built a fresh session after a failed read

- **WHEN** localStorage holds that fresh session, IndexedDB holds the real one, and a restore runs
- **THEN** the restore is refused and the real cards stay

#### Scenario: One read fails during a background pull

- **WHEN** a pull cannot read the session
- **THEN** cards, settings and sync cursors are as they were, and the next pull starts from the same point

#### Scenario: A browser with no IndexedDB

- **WHEN** the database cannot be opened twice running
- **THEN** localStorage is read, and an empty one does mean a new device

Source: `lib/review/persistence.ts` (`readSession`, `replaceSession`), `lib/idb/db.ts` (`idbTryGet`), `components/sync/replaceLocalFlows.test.tsx`.

## MODIFIED Requirements

### Requirement: A backup file must match the schema (baseline)

`isBackupFile` SHALL require `version` 1, a string `exportedAt`, a `cards` array of base-shaped cards,
`limits.name` and `limits.evolution` with numeric per-day limits, and the five numeric core settings.
`limits.reverse` and other settings are optional. `validateBackup` SHALL call unreadable or
malformed files, and a file holding one card twice in one locale, not a valid backup, and SHALL name a
`version` that is present and not 1. A failed check SHALL write nothing.

#### Scenario: Newer version

- **WHEN** the file has `version: 2`
- **THEN** the error is "Backup version 2 isn't supported."

#### Scenario: Two copies of one card

- **WHEN** the file holds one card twice in one locale, with no locale read as English
- **THEN** the error is "This file isn't a valid poke-memory backup."; the same species in two locales is accepted

#### Scenario: Missing version

- **WHEN** the file has no `version`
- **THEN** the error is "This file isn't a valid poke-memory backup."

Evidence: `lib/backup/schema.ts:34-74`; `lib/backup/io.ts:63-85`; `lib/backup/schema.test.ts:38-426`;
`lib/backup/io.test.ts:437-472`.

### Requirement: A guest or superuser restore replaces the session and settings, then reloads

After a file validates, Settings SHALL ask for confirmation. For a guest, or with a superuser flag on,
on yes `applyBackup` SHALL save both and the page SHALL reload; if either save fails, nothing changes and
an error shows. This device's own `appVisitCount` and active language SHALL stay. Each card's
`state.stepStartedAt` SHALL become null. It does not merge, or touch the grade log, streak, pending
queue, sync status or cloud. Anyone else signed in takes the signed-in restore.

#### Scenario: Confirmed guest restore

- **WHEN** a guest confirms a valid backup
- **THEN** session and settings are replaced, card steps restart, and the page reloads

#### Scenario: Storage full

- **WHEN** the cards or the settings cannot be saved, or IndexedDB refuses the cards while localStorage would take them
- **THEN** cards and settings are as they were, the page does not reload, and it says the backup could not be saved, in the player's language

#### Scenario: Carrying on after a failed restore

- **WHEN** a restore fails and the player grades a card or tries again on the open page, then reloads
- **THEN** the grade is kept, or the second restore's cards and settings are both there

#### Scenario: Backup from another device

- **WHEN** the file holds another device's visit count and active language
- **THEN** this device keeps its own, and learns the languages in the file; on a fresh browser the active language is therefore English until the player picks another

#### Scenario: Signed-in restore with different settings

- **WHEN** a signed-in user with no superuser flag on confirms a backup whose settings differ from the last pushed ones
- **THEN** this replace does not run: the signed-in restore leaves settings alone, so nothing is pushed for them

#### Scenario: Card with no name

- **WHEN** a valid file holds a name card with no `name` or `spriteUrl`, and is applied over three saved cards
- **THEN** `validateBackup` passes and the next `loadSession` returns null (run against fake-indexeddb, recorded in #2235)

#### Scenario: Non-English locale

- **WHEN** a Japanese-locale user imports a bad file
- **THEN** the error shows in English

#### Scenario: Superuser flag on

- **WHEN** a signed-in person with a superuser flag on confirms a valid backup
- **THEN** it behaves as a guest restore, with the guest confirmation, and writes nothing to the cloud

Looks wrong: #2235 (a file can pass
validation and then make the session unreadable), #2238 (errors and the guest dialog are English only).

Evidence: `app/settings/page.tsx` (`handleImport`); `lib/backup/io.ts:94-118`;
`lib/backup/schema.ts:16-22`; `lib/review/persistence.ts:32-53`, `:269-271`, `:338-358`;
`lib/settings/persistence.ts:1161-1179`; `lib/backup/io.test.ts:404`, `:472`, `:479`;
`e2e/backup.spec.ts:126`, `:196`; `app/settings/page.test.tsx` "SettingsPage - backup restore (#2218)".

