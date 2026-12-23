## MODIFIED Requirements

### Requirement: A backup file must match the schema (baseline)

`isBackupFile` SHALL require `version` 1, a string `exportedAt`, a `cards` array of base-shaped cards,
`limits.name` and `limits.evolution` with numeric per-day limits, and the five numeric core settings.
`limits.reverse` and other settings are optional. `validateBackup` SHALL answer "This file isn't a valid
poke-memory backup." for unreadable or malformed files, and name a
`version` that is present and not 1. A file with two cards of one type, subject and locale SHALL get
the first answer. A failed check SHALL write nothing.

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

- **WHEN** the cards or the settings cannot be saved, or the cards only reach the localStorage fallback
- **THEN** cards and settings are as they were, the page does not reload, and it says the backup could not be saved, in the player's language

#### Scenario: Backup from another device

- **WHEN** the file holds another device's visit count and active language
- **THEN** this device keeps its own, and learns the languages in the file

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

