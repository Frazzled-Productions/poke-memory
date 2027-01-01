## 1. Failing regression tests

- [x] 1.1 Write failing-first real-`fake-indexeddb` regression tests in `lib/backup/export.invariant.test.ts`, `lib/idb/db.test.ts`, and `app/settings/export.test.tsx` proving that on `origin/qa`, a single forced read failure downloads a 0-card backup, persistent read failure downloads a 0-card backup instead of failing cleanly, earlier page fallback loses saved cards or downloads a partial split-brain backup, and a present non-string object record in IndexedDB with absent `localStorage` silently exports 0 cards with no alert; verified all failed red before their respective fixes.

## 2. Pure core export reader and Settings error handling

- [x] 2.1 Distinguish present non-string IndexedDB records (`{ status: "corrupt" }`) from genuinely absent keys (`{ status: "ok", value: null }`) and preserve `idbAvailable` in `finally` on asynchronous open rejections in `lib/idb/db.ts` (`idbReadKey`, `idbTryGet`), add pure `resolveSessionForExport` and thin `readSessionForExport` in `lib/review/persistence.ts` comparing both IndexedDB and localStorage even when IndexedDB is enabled after reload while favouring the active store on mutual card coverage to preserve authoritative daily limits, and tighten `covers` for reviewed-card preservation; verified by `lib/idb/db.test.ts`, `lib/idb/db.invariant.test.ts`, `lib/backup/export.invariant.test.ts`, `lib/review/persistence.test.ts`, and `app/settings/export.test.tsx`.
- [x] 2.2 Add pure `buildBackupPayload` and update `exportProgress` in `lib/backup/io.ts` to use `readSessionForExport` and return `ExportResult`; verified by `lib/backup/io.test.ts` and `lib/backup/export.invariant.test.ts`.
- [x] 2.3 Add `settings.backup.exportFailed` to `messages/{en,ja,zh-Hans,zh-Hant}.json`, regenerate `messages/xx-pseudo.json`, and render an inline `role="alert"` error in `app/settings/page.tsx` that clears on retry; verified by multi-locale tests in `app/settings/page.test.tsx` and `npm run lint:i18n` / `npm run lint:pseudo-locale`.

## 3. Mutation checks, OpenSpec, changelog, and verification

- [x] 3.1 Kill local mutants in `lib/idb/db.ts` (collapsing `typeof entry.value !== "string"` back to `{ status: "ok", value: null }`, killed by 5 tests across `lib/idb/db.test.ts` and `lib/backup/export.invariant.test.ts`) and `lib/review/persistence.ts` (collapsing `idb.status === "corrupt"` to `{ ok: true, session: null }`, killed by 5 tests including the 250-seed oracle, plus the prior `idb.status === "failed"` and `"diverged"` mutants); all mutants reverted cleanly.
- [x] 3.2 Add changelog fragment `changelog.d/unreleased/2474-export-failed-read.md` (`kind: fixed`) and validate `openspec validate fix-export-failed-read --strict`.
- [x] 3.3 Run `npm run lint`, `npm run typecheck`, Vitest (node + affected jsdom), `npm run test:i18n-leak`, and diff coverage check against `origin/qa`.
