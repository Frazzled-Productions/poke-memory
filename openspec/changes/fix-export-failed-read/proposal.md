## Why

`exportProgress` in `lib/backup/io.ts` previously called `loadSession()` and treated a `null` return as an empty session (`{ cards: [], limits: DEFAULT_LIMITS }`). Because `loadSession()` returns `null` both when no session exists and when an IndexedDB read fails or was disabled earlier on the page (#2236), a single failed read caused "Export progress" to silently download a valid-looking 0-card JSON backup with no error (#2474).

Players could rely on that empty file believing their progress was safely backed up.

## What Changes

- `lib/idb/db.ts`: update `idbReadKey` and `idbTryGet` (exporting `IdbTryGetResult`) to distinguish a present non-string record (`{ status: "corrupt" }`) from a genuinely absent key (`{ status: "ok", value: null }`), and restore `idbAvailable` in `finally` so asynchronous open rejections (such as `VersionError`) never flip IndexedDB off on the page.
- `lib/review/persistence.ts`: add a pure core decision function `resolveSessionForExport` and thin I/O shell `readSessionForExport`. It retries once via `idbTryGet`, never disables or reconnects IndexedDB on the open page, always compares IndexedDB and localStorage whenever IndexedDB succeeds (even when IndexedDB is enabled after a reload), favours the active store (`stored` when `idbWasAvailable`, `fallback` otherwise) on mutual card coverage so authoritative daily limits are preserved, fails closed on persistent IndexedDB read failure, present non-string IndexedDB records (`corrupt`), unopenable IndexedDB on an IndexedDB-capable browser, corrupt stored JSON, unreadable localStorage fallback, or split-brain divergence between IndexedDB and localStorage, and returns `{ ok: true, session: null }` only when no session is stored. Also tighten `covers` so cards with `reps > 0`, `lapses > 0`, or `firstSeen !== null` are never skipped as unreviewed.
- `lib/backup/io.ts`: extract pure `buildBackupPayload` and update `exportProgress` to read via `readSessionForExport`, returning `{ ok: true } | { ok: false; reason: "read-failed" }` and triggering no download when reading fails.
- `app/settings/page.tsx`: handle `exportProgress` failures in `handleExport`, displaying an inline `role="alert"` error message beneath the Export button using `t("settings.backup.exportFailed")` and clearing it on retry.
- `messages/{en,ja,zh-Hans,zh-Hant}.json` and regenerated `messages/xx-pseudo.json`: add `settings.backup.exportFailed` in every supported locale.
- `lib/idb/db.test.ts`, `lib/backup/export.invariant.test.ts`, `lib/backup/io.test.ts`, `app/settings/page.test.tsx`, `app/settings/export.test.tsx`: add failing-first real-`fake-indexeddb` regression tests (including present non-string object records with absent `localStorage`, enabled IDB custom limits vs legacy `localStorage` `[]`, and mutual-coverage tie-breaking), 400-seed deterministic invariant tests for `resolveSessionForExport`, and multi-locale Settings export error/retry tests.

## Capabilities

### Modified Capabilities

- `local-data-and-backup`: update the JSON backup export requirement so `exportProgress` retries once on a transient IndexedDB read failure, refuses to download anything when stored progress cannot be read safely, and surfaces a translated error alert in Settings.

## Also touches

- Review and quiz screens (home): no change, because export only runs from Settings and `readSessionForExport` does not alter `isIdbAvailable` or `loadSession`.
- Pokédex: no change, because Pokédex does not call `exportProgress`.
- Pasture: no change, because Pasture does not call `exportProgress`.
- Stats: no change, because Stats does not call `exportProgress`.
- Journey: no change, because Journey does not call `exportProgress`.
- Settings: Export button now surfaces an inline translated `role="alert"` error when `exportProgress` returns `{ ok: false, reason: "read-failed" }` and clears it on the next attempt.
- What's new: no change, because no release note screen entry is added directly (handled by changelog fragments).
- Guest mode (localStorage): browsers without IndexedDB continue exporting from localStorage; pre-migration localStorage sessions export cleanly; failed or corrupt localStorage reads fail closed instead of exporting empty.
- Cloud sync and database migrations (D1/Supabase, both projects): no change, because backup export is local-only and no table, migration, or sync leg changes.
- Superuser mode and QA-seed scenarios: no change, because export already reads the local session as-is with no mastery gate or cloud write.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): adds `settings.backup.exportFailed` across all four catalogues and regenerates `messages/xx-pseudo.json`.
- Push notifications and the service worker (offline): no change, because backup export makes no network call and touches no SW caches.
- Sign-in: no change, because auth and account switching are untouched (`readSession` keeps its existing contract for sign-in and pull).
- Privacy notice and sub-processors: no change, because no data leaves the device and no sub-processor changes.
- Accessibility (keyboard, screen reader, reduced motion): the new inline export error uses `role="alert"` matching the adjacent import error, so screen readers announce export failures immediately.
- README screenshots: no change, because the error alert is only shown after a storage read failure and default Settings visuals are unchanged.
- Changelog fragments and the release: adds one `fixed` fragment in `changelog.d/unreleased/2474-export-failed-read.md`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Fixing the broader page-level IndexedDB fallback persistence bug (#2236).
- Translating pre-existing English-only backup import validation errors (#2238) or changing the backup file schema/version.
- Adding a new retry button, toast, modal, or settings toggle.

## Owner decisions

- 31 December 2026: Zero Known Bugs Policy and Anti-Feature-Slop Guardrails (Fraser) - fix confirmed data-trust bug #2474 immediately on a Draft `[Fixer]` PR targeting `qa`, with minimal inline error wording in all supported locales and zero unsolicited UI chrome.

## Removes

Nothing, because `loadSession` and `readSession` keep their existing contracts for their current callers; only `exportProgress` moves from `loadSession` to `readSessionForExport`.

## Clarifications

None needed on 31 December 2026: issue #2474 states the exact fault, reproduction, and expected behaviour (refuse to download on unreadable cards and show a translated error in every language).
