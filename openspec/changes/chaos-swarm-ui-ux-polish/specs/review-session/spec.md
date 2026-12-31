## MODIFIED Requirements

### Requirement: One-shot nudges wait for their moment (baseline)

Nudges SHALL float in the non-squashing top overlay stack (Higher or Lower, scope, Almost mastered, offline) without shifting the Practice card. None SHALL show before first-visit dismissal. Gates: Higher or Lower needs 2 seen species; Almost mastered needs a blocked species with that preset off; scope needs empty scope, never-opened control and 3 sessions; offline needs no download, no superuser flag and 3 slow loads or 5 sessions (counted once per tab on first grade).

#### Scenario: Reload in the same tab
- **WHEN** the page reloads and a card is graded in the same browser tab session
- **THEN** the practice count does not rise again

#### Scenario: Already downloaded
- **WHEN** an offline download exists
- **THEN** the offline nudge stays hidden

#### Scenario: Active nudges do not squash the Practice card
- **WHEN** one or more Practice nudges are visible on a `375x667` viewport
- **THEN** the `[data-card-region]` bounding box keeps the same vertical position and height (within 2 px) as when no nudges are shown

## ADDED Requirements

### Requirement: Transient notices and toasts float without squashing page content

Transient top notices (storage quota, grade error, auth error, account switch error, layout-level machine-translation banner, Practice nudges, and the multiple-choice learning banner) and bottom toasts (`BadgeToast`, `ProtectionToast`, `PwaInstallNudge`) SHALL render in shared `fixed` overlay stacks with `pointer-events: none` on the wrapper and `pointer-events: auto` on each card, so they never shift page content and stack with a gap instead of overlapping.

#### Scenario: Multiple alerts and nudges fire simultaneously on mobile Practice
- **WHEN** `MachineTranslationBanner`, `AuthErrorBanner`, and Practice nudges are visible at once on a `375x667` viewport
- **THEN** `[data-card-region]` retains its unshifted bounding box, `#floating-top-stack` passes pointer events through, and dismissing any notice leaves the card position unchanged

#### Scenario: Badge and streak-protection toasts fire together
- **WHEN** both `BadgeToast` and `ProtectionToast` mount inside the root layout
- **THEN** both portal into `#floating-bottom-stack` above `--bottom-nav-height` and stack cleanly without overlapping

### Requirement: Practice cards stay unclipped on small screens and AX5 large text

`ReviewCardLayout`, `PokemonCard`, `EvolutionCardLayout`, and `SpritePicker` SHALL cap sprite heights against AX5 root-font scaling, allow internal vertical scrolling inside `[data-card-region]` when content exceeds the viewport, and keep `SpritePicker` tiles at usable tap heights so neither cards nor picker tiles clip or collapse.

#### Scenario: Mobile SE revealed flashcard
- **WHEN** a name or evolution card is revealed on a `375x667` viewport
- **THEN** the card fits without clipping its sprite, heading, or controls

#### Scenario: AX5 large text on Practice
- **WHEN** the root font size is 32 px on a `390x844` viewport
- **THEN** the page has zero horizontal overflow and `SpritePicker` tiles retain at least 72 px height
