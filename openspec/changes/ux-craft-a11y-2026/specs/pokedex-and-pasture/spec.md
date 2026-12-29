## MODIFIED Requirements

### Requirement: Tile appearance by class (baseline)

A tile SHALL link to `/pokedex/<id>` and always show its zero-padded number. Mastered tiles SHALL be
emerald with a tick, learning tiles amber with a dot and a grey dimmed sprite, locked tiles zinc with
a silhouette that stays visible in dark mode (inverted to a light frosted shape on the dark tile).
Superuser `pretendAllMastered` SHALL render every tile as mastered. Every tile SHALL show a visible
focus ring when focused from the keyboard.

#### Scenario: Locked tile

- **WHEN** a tile is locked
- **THEN** the sprite is `brightness-0` (inverted in dark mode), the link is labelled `Pokémon #NNN, locked` and the alt is `#NNN (locked)`

#### Scenario: Superuser flag on

- **WHEN** `pretendAllMastered` is on
- **THEN** every tile and generation count reads as mastered, and no card changes

Source: `components/pokedex/PokedexGrid.tsx`.

### Requirement: Locked names stay out of sight but not out of the DOM (baseline)

A locked tile SHALL show no visible name and SHALL NOT expose the species name to assistive technology,
so a screen reader hears only what the tile shows (#2297). Learning and mastered tiles SHALL include their
mastery status in the link's accessible name.

#### Scenario: Screen reader on a locked tile

- **WHEN** a screen reader moves through a locked tile
- **THEN** it reads the number and "locked", and no species name

#### Scenario: Screen reader on a mastered tile

- **WHEN** a screen reader moves through a mastered tile
- **THEN** it reads the localised name and "mastered"

## ADDED Requirements

### Requirement: Type badges meet WCAG AA

Every one of the 18 type badges (`TYPE_COLORS`) SHALL carry its label at 4.5:1 or more on its fill,
enforced by a unit test that reads the literal fill colour. Bright fills SHALL use dark text.

#### Scenario: Bug badge
- **WHEN** a Bug type badge renders
- **THEN** its white label is at least 4.5:1 on the fill (it was 1.98:1)

### Requirement: Pasture decoration honours Reduce Motion

With `prefers-reduced-motion: reduce`, Pasture sparkle overlays and sprite hops SHALL not animate, in
addition to the idle motion the Pasture already stops.

#### Scenario: Reduce Motion on the Pasture
- **WHEN** Reduce Motion is on and a sprite is tapped
- **THEN** no sparkle or hop animation plays

### Requirement: Detail page shows the transliteration

The Pokédex detail page and evolution cards SHALL show the name's transliteration (rōmaji or pinyin)
under a CJK name when the seed has one, with the CJK name and transliteration marked with their own
`lang` attributes.

#### Scenario: Japanese name with rōmaji
- **WHEN** the Pokémon-name language is Japanese and the detail page of an unlocked Pokémon opens
- **THEN** the Japanese name has `lang="ja"` and its rōmaji shows beneath it
