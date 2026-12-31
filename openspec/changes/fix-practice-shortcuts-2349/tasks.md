## 1. Failing regression and property tests

- [x] 1.1 Write failing-first regression tests in `components/review/ReviewSession.test.tsx` (`Keyboard shortcut guards (#2349)`) covering `Cmd+1`, `Ctrl+2`, `Alt+3`, `Cmd+4`, `Ctrl+5`, `Cmd/Ctrl+Z` inside `<input>`, `<textarea>`, and `contentEditable`, `?` on reverse cards, and `?` on end screens followed by `Ctrl+Z` undo; confirmed all 10 failed red against `origin/qa`.
- [x] 1.2 Write unit and 1,000-iteration deterministic seeded property tests in `lib/review/shortcuts.test.ts` covering modifier, focus, language-panel, overlay-availability, and undo invariants.

## 2. Pure shortcut helpers and ReviewSession wiring

- [x] 2.1 Implement `hasPrimaryModifier`, `decidePracticeShortcut`, `shouldTriggerUndoShortcut`, `isEditableElement`, and `isTextInputEvent` in `lib/review/shortcuts.ts`.
- [x] 2.2 Wire `components/review/ReviewSession.tsx` to `lib/review/shortcuts.ts`, mount `KeyboardShortcutsOverlay` on all four `ReviewCardLayout` branches (flip, cry, reverse, countdown), and track `canShowShortcutsOverlayRef` so `?` is a clean no-op on non-overlay screens; verified by `lib/review/shortcuts.test.ts` (6/6) and `components/review/ReviewSession.test.tsx` (159/159).

## 3. Mutation checks, OpenSpec validation, changelog, and build gates

- [x] 3.1 Kill 2 local mutations in `lib/review/shortcuts.ts` and revert cleanly: (a) disabling `hasPrimaryModifier` guard in `decidePracticeShortcut` (killed by 3/6 tests incl. seeded property test) and (b) disabling `isTextInputFocused || isLanguagePanelOpen` guard in `shouldTriggerUndoShortcut` (killed by 2/6 tests incl. seeded property test).
- [x] 3.2 Add changelog fragment `changelog.d/unreleased/2349-practice-shortcuts.md` (`kind: fixed`).
- [x] 3.3 Run `openspec validate fix-practice-shortcuts-2349 --strict`, `npm run lint`, `npm run typecheck`, Vitest, diff coverage (`>= 90%`), and em-dash check (0 em dashes).
