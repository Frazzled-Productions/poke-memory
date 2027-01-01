## MODIFIED Requirements

### Requirement: Keyboard controls the session (baseline)

Unless focus is in a text field, the language panel is open, or `Cmd`/`Ctrl`/`Alt` is held, `?`
(allowing `Shift`) SHALL open the overlay only when mounted (flip, cry, reverse, countdown) and do
nothing otherwise; Escape SHALL close it; Space/Enter SHALL reveal unless a link or button has
focus; after reveal 1, 2, 4 and 5 (with 3 as Good) SHALL grade only with no modifier, including
`Shift`. While open, these keys SHALL NOT reach the card.

#### Scenario: Focus in a text field
- **WHEN** an input has focus and Space is pressed
- **THEN** nothing is revealed

#### Scenario: Enter on a focused link
- **WHEN** the skip link has focus on an unrevealed card and Enter is pressed
- **THEN** the skip link is followed and the card stays unrevealed

#### Scenario: Grade key before reveal
- **WHEN** 1 is pressed before reveal
- **THEN** nothing happens

#### Scenario: Shortcut overlay on a reverse card
- **WHEN** `?` is pressed on a reverse card
- **THEN** the keyboard shortcuts dialog opens, and Escape closes it

#### Scenario: Question mark on an end screen
- **WHEN** `?` is pressed on All caught up and the player then undoes back to a flip card
- **THEN** `?` opens nothing, does not call `preventDefault`, and the overlay does not phantom-open after undo

#### Scenario: Modified digit
- **WHEN** Cmd+1, Ctrl+2, Alt+3, Cmd+4, Ctrl+5, or Shift+1..5 (including on digit-producing layouts such as AZERTY where Shift+digit emits key `"1"` with `shiftKey: true`) is pressed on a revealed card
- **THEN** the card is not graded and `preventDefault` is not called

#### Scenario: Shift+? opens the shortcut overlay
- **WHEN** Shift+? (`key: "?"` with `shiftKey: true`) is pressed on a card screen that mounts the overlay
- **THEN** the keyboard shortcuts dialog opens and `preventDefault` is called

#### Scenario: Keys with the overlay open
- **WHEN** the shortcut overlay is open on a revealed card and 1 or Space is pressed
- **THEN** the card behind the overlay is not graded or revealed, and Escape still closes the overlay

Source: `lib/review/shortcuts.ts`, `components/review/ReviewSession.tsx`, `lib/review/shortcuts.test.ts`, `components/review/ReviewSession.test.tsx`.

### Requirement: The undo shortcut has its own listener (baseline)

Cmd or Ctrl+Z, without Shift or Alt, SHALL undo while Undo is armed and no grade is running,
provided focus is not in an editable text field (`<input>`, `<textarea>`, `<select>`, or
`contentEditable`) and the language switcher panel is not open. It continues to work on end screens
when no text field has focus.

#### Scenario: Undo with a text field focused
- **WHEN** Cmd+Z or Ctrl+Z is pressed inside a focused `<input>`, `<textarea>`, or `contentEditable` element while Undo is armed
- **THEN** `preventDefault` is not called, native text undo is preserved, and the last grade is not undone

#### Scenario: Undo on an end screen with no text field focused
- **WHEN** Ctrl+Z is pressed on All caught up while Undo is armed and no text field is focused
- **THEN** the last grade is undone and the session returns to the revealed card

Source: `lib/review/shortcuts.ts` (`shouldTriggerUndoShortcut`, `isEditableElement`, `isTextInputEvent`), `components/review/ReviewSession.tsx`, `lib/review/shortcuts.test.ts`, `components/review/ReviewSession.test.tsx`.
