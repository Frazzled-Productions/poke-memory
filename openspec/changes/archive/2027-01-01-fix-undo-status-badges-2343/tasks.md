## 1. Regression tests

- [x] 1.1 Add failing regression tests in `components/review/ReviewSession.test.tsx` proving button undo, Cmd+Z undo, and first-graduation undo left mastered-count, due-count, and has-history caches on the undone value.

## 2. Implementation

- [x] 2.1 Extract `deriveProfileSessionCaches` and `syncProfileSessionCaches` into `lib/profile/sessionCaches.ts`.
- [x] 2.2 Wire `ReviewSession` mount, grade, and `handleUndo` to `syncProfileSessionCaches`, route Cmd/Ctrl+Z through `handleUndoRef`, apply undo cache/UI reverts synchronously before persistence, and serialise undo persistence onto `persistenceChainRef`.
- [x] 2.3 Add a 1,000-iteration seeded invariant test in `lib/profile/sessionCaches.test.ts`.

## 3. Verification

- [x] 3.1 Run `openspec validate fix-undo-status-badges-2343 --strict`, `npm run lint`, `npm run typecheck`, Knip, `jscpd@4.0.5`, Vitest, and 100% diff coverage.
