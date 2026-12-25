## RENAMED Requirements

- FROM: `### Requirement: One IndexedDB failure turns it off until the next page load (baseline)`
- TO: `### Requirement: An IndexedDB failure turns off that record until the next page load`

## ADDED Requirements

### Requirement: A failed read never passes for an empty device

Sign-in and a background pull SHALL read the session twice before calling it absent. Where the page has
already fallen back to localStorage and IndexedDB holds reviewed cards that copy lacks, they and a
replacement save SHALL change nothing. A record that cannot be read at all SHALL NOT stop them: reads and
saves use localStorage, and the record is left as it is. Only sign-in and a refused save SHALL turn
IndexedDB back on, as Practice may be showing a stand-in session.

#### Scenario: One read fails at sign-in

- **WHEN** a guest with reviews signs in and the first read of the session fails
- **THEN** the second read finds the cards and the choice is offered

#### Scenario: A restore after the page fell back

- **WHEN** an earlier read failed, the session is readable again, and the player restores a backup
- **THEN** the first try changes nothing, and the second keeps this device's cards, pushed or not

#### Scenario: Practice built a fresh session after a failed read

- **WHEN** localStorage holds that fresh session, IndexedDB holds the real one, and a restore runs
- **THEN** the restore is refused and the real cards stay

#### Scenario: The session record can never be read

- **WHEN** every read of the record fails
- **THEN** sign-in, a background pull and each kind of restore still complete, using localStorage on this load and later ones, and nothing is written to the record

#### Scenario: An unreadable record becomes readable

- **WHEN** a later load can read the record again
- **THEN** its reviewed cards are back, and the next pull adds the cloud's

#### Scenario: A browser with no IndexedDB

- **WHEN** the database cannot be opened twice running
- **THEN** localStorage is read, and an empty one does mean a new device

Source: `lib/review/persistence.ts` (`readSession`, `replaceSession`), `lib/idb/db.ts` (`idbTryGet`), `components/sync/replaceLocalFlows.test.tsx`.

## MODIFIED Requirements

### Requirement: An IndexedDB failure turns off that record until the next page load

`idbGet`, `idbSet` and `idbDelete` SHALL never throw. When one fails they SHALL log a warning and turn
IndexedDB off for that key only, or for every key when the database cannot be opened. Later calls for it
SHALL do nothing (`idbGet` returns null) until the page reloads. A non-string value in `kv` SHALL read
as null. `idbTryGet`, `idbTrySet` and `idbTryDelete` SHALL try even when it is off and report the result.

#### Scenario: A read fails once

- **WHEN** `db.get` throws
- **THEN** `idbGet` returns null, `isIdbAvailable` is false for that key, the next `idbGet` for it does not touch the database, and other keys still work

Evidence: `lib/idb/db.ts:65-70`, `:81-115`; `lib/idb/db.test.ts:272-284`, `:314-327`, `:357-369`,
`:398-403`.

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

