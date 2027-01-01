## MODIFIED Requirements

### Requirement: The JSON backup holds cards, limits and settings only (baseline)

`exportProgress` SHALL download `poke-memory-backup-<date>.json` with `version` 1, `exportedAt`, `cards`,
`limits` and `settings`, for guests and signed-in users, from local data with no network call, and SHALL
return `{ ok: true }`. It SHALL use an empty card list and default limits only when `readSessionForExport`
confirms no session is stored. The grade log, streak, daily summary and sync state are not in the file.

#### Scenario: Offline export

- **WHEN** a guest with no network presses Export
- **THEN** the file downloads from local data and contains their saved cards

#### Scenario: No saved session

- **WHEN** neither IndexedDB nor localStorage holds a stored session
- **THEN** `exportProgress` returns `{ ok: true }` and downloads a file with an empty `cards` array and default limits

Source: `lib/backup/io.ts` (`buildBackupPayload`, `exportProgress`), `lib/backup/schema.ts`, `lib/backup/io.test.ts`, `lib/backup/export.invariant.test.ts`.

## ADDED Requirements

### Requirement: Backup export fails closed when saved progress cannot be read safely

`readSessionForExport` SHALL retry a transient IndexedDB read failure once without changing IndexedDB
availability flags on the open page. Whenever stored progress cannot be read safely or stores have
diverged, `exportProgress` SHALL download nothing and return `{ ok: false, reason: "read-failed" }`,
and Settings SHALL show `settings.backup.exportFailed` as an inline `role="alert"` in the active locale.

#### Scenario: Single transient IndexedDB read failure

- **WHEN** two reviewed cards are saved in IndexedDB and the first read attempt fails while the retry succeeds
- **THEN** `exportProgress` returns `{ ok: true }` and downloads a backup containing both saved cards

#### Scenario: Persistent IndexedDB read failure

- **WHEN** both IndexedDB read attempts fail while the user clicks Export in Settings
- **THEN** `exportProgress` downloads nothing and returns `{ ok: false, reason: "read-failed" }`, IndexedDB remains enabled on the page, and Settings renders `settings.backup.exportFailed` in a `role="alert"` element with WCAG AA (`>= 4.5:1`) contrast in light and dark themes and scrolls the full alert clear of the footer and bottom tab bar at narrow large-text viewports (`320x700` at `125%` text)

#### Scenario: Earlier IndexedDB failure on the page or after reload

- **WHEN** both IndexedDB and localStorage hold sessions (whether IndexedDB is currently disabled or enabled after a reload) and the user clicks Export
- **THEN** if one store strictly covers every reviewed card of the other, that store is exported; if both stores mutually cover each other's reviewed cards (for example enabled IndexedDB with custom daily limits and empty cards alongside a legacy `[]` record in localStorage), the active store (`stored` when IndexedDB is enabled, `fallback` when IndexedDB was disabled on the open page) is exported so authoritative daily limits are preserved; if both stores hold independent reviewed progress that neither covers, nothing downloads and Settings shows `settings.backup.exportFailed`

#### Scenario: Asynchronous IndexedDB open rejection

- **WHEN** both `openAppDb()` attempts reject asynchronously (such as a `VersionError`) during `exportProgress`
- **THEN** `idbTryGet` restores `idbAvailable` in `finally`, `exportProgress` downloads nothing and returns `{ ok: false, reason: "read-failed" }`, `isIdbAvailable` remains unchanged, and subsequent saves continue routing to IndexedDB once available

#### Scenario: Non-English locale export failure

- **WHEN** a user in `ja`, `zh-Hans`, or `zh-Hant` clicks Export and `exportProgress` returns `{ ok: false, reason: "read-failed" }`
- **THEN** Settings renders the locale's translated `settings.backup.exportFailed` message in a `role="alert"` element, and a subsequent successful Export clears the alert

#### Scenario: Present non-string IndexedDB record

- **WHEN** IndexedDB holds a present non-string value (such as an object, number, `null`, or stored `undefined`) under the review session key and `localStorage` is absent
- **THEN** `idbTryGet` returns `{ status: "corrupt" }`, `exportProgress` downloads nothing and returns `{ ok: false, reason: "read-failed" }`, and Settings renders `settings.backup.exportFailed` in a `role="alert"` element in the active locale

#### Scenario: Seeded read-state combinations

- **WHEN** 400 deterministic seeded combinations vary IndexedDB status (including `corrupt`), IndexedDB presence, active-store availability, daily limits, and localStorage state in `resolveSessionForExport`
- **THEN** every outcome matches the independent oracle, no reviewed card from either readable store is ever silently dropped, and mutual card coverage preserves the active store's authoritative limits

Source: `lib/idb/db.ts` (`idbReadKey`, `idbTryGet`), `lib/review/persistence.ts` (`resolveSessionForExport`, `readSessionForExport`), `lib/backup/io.ts` (`exportProgress`), `app/settings/page.tsx` (`handleExport`), `messages/{en,ja,zh-Hans,zh-Hant,xx-pseudo}.json`, `lib/idb/db.test.ts`, `lib/backup/export.invariant.test.ts`, `app/settings/page.test.tsx`, `app/settings/export.test.tsx`.
