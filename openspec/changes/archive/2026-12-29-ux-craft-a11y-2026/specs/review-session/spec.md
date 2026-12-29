## MODIFIED Requirements

### Requirement: Keyboard controls the session (baseline)

Unless focus is in a text field or the language panel is open, `?` SHALL set the shortcut overlay open, Escape
SHALL close it, Space or Enter SHALL reveal unless a link or button has focus, and after reveal 1, 2, 4 and 5
SHALL grade with 3 as a second Good. Grade keys SHALL NOT check modifiers (#2349). While the overlay is open
these keys SHALL NOT reach the card.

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
- **THEN** no dialog opens, because only the flip layouts render the overlay (#2349)

#### Scenario: Modified digit
- **WHEN** Cmd+1 is pressed on a revealed card
- **THEN** the card is graded (#2349)

#### Scenario: Keys with the overlay open
- **WHEN** the shortcut overlay is open on a revealed card and 1 or Space is pressed
- **THEN** the card behind the overlay is not graded or revealed, and Escape still closes the overlay

## ADDED Requirements

### Requirement: The shortcut overlay holds the keyboard

While open, the shortcut overlay SHALL take every key except Tab and Escape in the capture phase, so Space,
Enter and digits do not reveal or grade the card behind it. It SHALL be an `aria-modal` dialog that returns
focus to the control that opened it when it closes.

#### Scenario: Close returns focus
- **WHEN** the overlay opened from the `?` button is closed with Escape
- **THEN** focus returns to the `?` button

### Requirement: Grade colours meet WCAG AA and mean the same everywhere

The four grades SHALL use one palette (`lib/theme/grade-palette.ts`, mirrored as `--grade-*` tokens in
`app/globals.css`): Again red, Hard amber, Good green, Easy blue. Every button label SHALL be at least 4.5:1 on
its fill and its hover fill. Grade buttons, the swipe hint, the Practice sidebar recents and the grade
breakdown bar SHALL all use it. Interval previews SHALL use tabular figures at full opacity, so they keep the
same 4.5:1 as the label.

#### Scenario: Grade buttons on any theme
- **WHEN** the grade buttons render under any mascot and intensity
- **THEN** each label meets 4.5:1 on its own fill (Again 4.83:1, Hard 5.02:1, Good 5.48:1, Easy 5.93:1)

#### Scenario: Breakdown bar under the buttons
- **WHEN** the grade breakdown bar shows Good and Easy counts
- **THEN** Good is green and Easy is blue, the same as the buttons

### Requirement: The flashcard is an elevated surface with a calm reveal

The active flip, evolution, multiple-choice and typed-entry card SHALL sit on a raised card surface
(`bg-surface`, `text-surface-fg`, border, shadow) above the page; the reverse sprite picker keeps its edge-to-edge
tile grid. The answer SHALL enter with a short rise and fade only when the user has not asked for reduced motion.
With Reduce Motion on, the answer SHALL appear at once. On devices with a hover pointer the grade buttons SHALL
show their key (`1`, `2`, `4`, `5`) as a keycap hint.

#### Scenario: Reveal with Reduce Motion on
- **WHEN** `prefers-reduced-motion: reduce` is set and a card is revealed
- **THEN** the answer shows without animation

#### Scenario: Touch device
- **WHEN** the device has no hover pointer
- **THEN** no keycap hints show

### Requirement: Option cards answer from the keyboard without spoilers

Multiple-choice and reverse sprite-picker cards SHALL accept 1 to 4 to choose an option while unanswered, and
Higher or Lower SHALL accept the left and right arrows. Before the user answers, picker tiles SHALL be labelled
"Option N of 4" and SHALL NOT expose the Pokémon's name to assistive technology; names are announced only after
answering. Higher or Lower SHALL keep its live region mounted so results are announced.

#### Scenario: Screen reader on an unanswered picker
- **WHEN** a screen reader moves through the four tiles of an unanswered picker card
- **THEN** it hears "Option 1 of 4" to "Option 4 of 4" and no names

#### Scenario: Digit on a multiple-choice card
- **WHEN** 2 is pressed on an unanswered multiple-choice card with no text field focused
- **THEN** the second option is chosen

### Requirement: Practice fits short and keyboard-covered screens

The Practice page SHALL keep its fixed-height mobile layout up to the `md` breakpoint (768 px), so landscape
phones from 640 to 767 px wide keep the grade buttons on screen. The typed-entry card SHALL scroll inside its
card region when the on-screen keyboard covers it, and its input SHALL be 16 px on mobile so iOS does not zoom
on focus. The scope panel SHALL open as a scrollable overlay capped to the viewport on mobile.

#### Scenario: Landscape phone
- **WHEN** Practice renders at 667 by 375
- **THEN** the grade buttons are within the viewport

#### Scenario: Keyboard open on typed entry
- **WHEN** the on-screen keyboard is open on a typed-entry card
- **THEN** the submit control can be scrolled into view
