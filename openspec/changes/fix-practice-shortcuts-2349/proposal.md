## Why

Three keyboard shortcut defects existed in `components/review/ReviewSession.tsx` (issue #2349):
1. Grade keys (`1` to `5`) ignored modifier keys (`Cmd`, `Ctrl`, `Alt`, `Shift`), so modified chords such as `Cmd+1` or `Shift+1` graded a revealed card by accident and called `preventDefault()`.
2. The `Cmd/Ctrl+Z` undo listener had no focused-text-field, language-switcher, or `Alt` guard, so pressing `Cmd/Ctrl+Z` inside a focused `<input>`, `<textarea>`, `<select>`, or `contentEditable` element (notably on typed-entry cards) blocked native text undo and undid the last card grade.
3. Pressing `?` always called `preventDefault()` and latched `showKeyboardShortcuts = true`, even though only the flip and cry layouts mounted `KeyboardShortcutsOverlay`. On reverse cards and the countdown screen no dialog opened, and on end screens the latched state caused the overlay to phantom-open later (for example after undoing from the end screen).

## What Changes

- `lib/review/shortcuts.ts`: extract pure shortcut decision helpers (`hasPrimaryModifier`, `decidePracticeShortcut`, `shouldTriggerUndoShortcut`, `isEditableElement`, `isTextInputEvent`) that reject `Cmd`/`Ctrl`/`Alt` chords on Practice shortcuts, reject `Shift` on digit grading (`1` to `5`) while preserving `Shift+?` for help, protect text fields and open language panels from `Cmd/Ctrl+Z`, and allow `?` only when the active screen mounts the overlay.
- `components/review/ReviewSession.tsx`: route both `keydown` listeners through `lib/review/shortcuts.ts`, mount `KeyboardShortcutsOverlay` on all four `ReviewCardLayout` branches (flip, cry, reverse, countdown), and track `canShowShortcutsOverlayRef` so pressing `?` on screens without the overlay (end screens, Higher or Lower, loading, error, no-match) is a clean no-op.
- `lib/review/shortcuts.test.ts` and `components/review/ReviewSession.test.tsx`: add failing-first regression tests covering modified digits (`Cmd/Ctrl/Alt/Shift+1..5`, including digit-producing layouts such as AZERTY where Shift+digit emits `"1"` with `shiftKey: true`), `Shift+?` help opening, `Cmd/Ctrl+Z` inside `<input>`/`<textarea>`/`contentEditable`, `?` on reverse cards and end screens (including post-undo), and a 1,000-iteration deterministic seeded property suite with an independent modifier oracle.

## Capabilities

### Modified Capabilities

- `review-session`: update `Keyboard controls the session (baseline)` and `The undo shortcut has its own listener (baseline)` to reflect modifier guards on Practice shortcuts, text-field and language-panel guards on `Cmd/Ctrl+Z`, and overlay-gated `?` handling.

## Also touches

- Review and quiz screens (home): `ReviewSession` keyboard shortcut handling and passing the existing `KeyboardShortcutsOverlay` into reverse and countdown `ReviewCardLayout` branches; no new controls, buttons, or settings.
- Pokédex, Pasture, Stats, Journey, Settings, What's new: no change, because these screens do not use `ReviewSession`'s keyboard listeners.
- Guest mode (localStorage): same shortcut fix applies to guests and signed-in players; no storage changes.
- Cloud sync and Supabase migrations (both projects): no change, because no sync leg or schema changes.
- Superuser mode and QA-seed scenarios: no change, because superuser flags and QA seeds are unaffected.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no user-visible strings are added or modified; digit grading requires no modifiers (including `Shift`) per #2349 while `Shift+?` remains allowed for help.
- Push notifications and the service worker (offline): no change, because offline and push paths are untouched.
- Sign-in, privacy notice and sub-processors: no change, because auth and telemetry are unaffected.
- Accessibility (keyboard, screen reader, reduced motion): improves keyboard accessibility by preserving browser tab shortcuts, native text-field undo, and consistent `?` overlay behaviour.
- README screenshots: no change, because no visual surface changes.
- Changelog fragments and the release: one `fixed` fragment in `changelog.d/unreleased/2349-practice-shortcuts.md`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Issue #2261 (Space and Enter on focused picker tiles or end-screen buttons), which is tracked separately.
- Adding new shortcuts or changing the `KeyboardShortcutsOverlay` content.

## Owner decisions

- 31 December 2026: Zero Known Bugs Policy prioritises fixing keyboard shortcut bug #2349 on `qa`.

## Removes

The inline `isTextInputFocused` helper and duplicated shortcut-guard branches inside `components/review/ReviewSession.tsx`, replaced by the pure helpers in `lib/review/shortcuts.ts`.

## Clarifications

None needed on 31 December 2026: issue #2349 specifies all three bugs and their expected behaviour.
