## MODIFIED Requirements

### Requirement: Tapping and holding a sprite (baseline)

A tap SHALL play the cry, hop for 600 ms and clear a new-arrival sparkle. Pressing for 500 ms SHALL open
a popover with name, first seen and interval, and SHALL NOT also count as a tap. Escape, an outside
press or Close SHALL dismiss it, and tapping the sprite SHALL dismiss it and still play. The popover
opens by pointer only. The cry uses its own `Audio` at full volume, falling back to `/cries/<id>.ogg`.
Dates use `dmy-year` in UTC, not the player's date setting.

#### Scenario: Long press

- **WHEN** the player holds for 500 ms and releases
- **THEN** the popover opens with no cry or hop

#### Scenario: Keyboard

- **WHEN** a keyboard player activates a sprite
- **THEN** it behaves as a tap and no popover opens

#### Scenario: Long press slides off the sprite

- **WHEN** the popover opens, the player releases outside the sprite without a click and the player then taps it
- **THEN** the first tap SHALL dismiss the popover and play the cry once

Source: `components/pasture/PasturePokemon.tsx:20`, `components/pasture/PasturePokemon.tsx:62`, `components/pasture/PasturePokemon.tsx:82`, `components/pasture/PasturePokemon.tsx:105`, `components/pasture/PasturePokemon.tsx:128`, `components/pasture/PasturePokemon.tsx:138`, `components/pasture/PasturePokemon.tsx:161`, `components/pasture/PasturePokemon.test.tsx:1`.
