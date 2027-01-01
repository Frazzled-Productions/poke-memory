## 1. Failing regression and property tests

- [x] 1.1 Write failing-first regression tests in `components/review/ReviewSession.test.tsx` (`Keyboard shortcut guards (#2349)`) covering `Cmd+1`, `Ctrl+2`, `Alt+3`, `Cmd+4`, `Ctrl+5`, `Shift+1..5` (including digit-producing layouts like AZERTY) while preserving `Shift+?`, `Cmd/Ctrl+Z` inside `<input>`, `<textarea>`, and `contentEditable`, `?` on reverse cards, and `?` on end screens followed by `Ctrl+Z` undo; confirmed failing RED before the fix.
- [x] 1.2 Write unit and 1,000-iteration deterministic seeded property tests with an independent modifier oracle in `lib/review/shortcuts.test.ts` covering modifier (including `Shift` on digits vs `Shift+?`), focus, language-panel, overlay-availability, and undo invariants.

## 2. Pure shortcut helpers and ReviewSession wiring

- [x] 2.1 Implement `hasPrimaryModifier`, `decidePracticeShortcut` (rejecting `Shift` for digit grading while preserving `Shift+?`), `shouldTriggerUndoShortcut`, `isEditableElement`, and `isTextInputEvent` in `lib/review/shortcuts.ts`.
- [x] 2.2 Wire `components/review/ReviewSession.tsx` to `lib/review/shortcuts.ts`, mount `KeyboardShortcutsOverlay` on all four `ReviewCardLayout` branches (flip, cry, reverse, countdown), and track `canShowShortcutsOverlayRef` so `?` is a clean no-op on non-overlay screens; verified by `lib/review/shortcuts.test.ts` and `components/review/ReviewSession.test.tsx`.

## 3. Mutation checks, OpenSpec validation, changelog, and build gates

- [x] 3.1 Kill local mutations in `lib/review/shortcuts.ts` and revert cleanly: (a) disabling `hasPrimaryModifier` guard, (b) disabling `!event.shiftKey` guard on digit grading in `decidePracticeShortcut`, and (c) disabling `isTextInputFocused || isLanguagePanelOpen` guard in `shouldTriggerUndoShortcut`.
- [x] 3.2 Add changelog fragment `changelog.d/unreleased/2349-practice-shortcuts.md` (`kind: fixed`).
- [x] 3.3 Run `openspec validate fix-practice-shortcuts-2349 --strict`, `npm run lint`, `npm run typecheck`, Vitest, diff coverage (`100%`), Knip, jscpd, gitleaks, and em-dash check (0 em dashes).
