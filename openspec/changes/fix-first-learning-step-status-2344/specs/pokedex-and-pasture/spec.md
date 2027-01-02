## MODIFIED Requirements

### Requirement: Grid class comes from the name card, and is not language-aware (baseline)

The page SHALL hydrate and build sessions with the active Pokémon-name locale and class each tile
from the active locale's name card via `derivePokedexGridProgress`: `locked` while both `firstSeen`
and `lastReview` are null, `mastered` at stability of at least 21 days, otherwise `learning`, and
`locked` when there is no card. An unseen row in another locale (such as `en`) SHALL NOT overwrite a
seen row in `ja`, `zh-Hans`, or `zh-Hant` (#2290/#2344).

#### Scenario: Only a Japanese card exists

- **WHEN** a species has one first-step or reviewed `ja` name card and no `en` card while studying in `ja`
- **THEN** hydration uses `ja`, no unseen `en` card overwrites the tile, and the tile reads `learning` (or `mastered`)

#### Scenario: First learning step

- **WHEN** a new card is graded Good and enters learning step 0 in any supported locale (`en`, `ja`, `zh-Hans`, `zh-Hant`)
- **THEN** `firstSeen` is set, `lastReview` stays null, and the tile reads `learning`

#### Scenario: Healed session is saved

- **WHEN** hydration heals an invalid card
- **THEN** the page saves the hydrated list, appended cards included

### Requirement: Introduced count (baseline)

The header SHALL show introduced default-form species out of the default-form total for the active
Pokémon-name locale, derived from the same `derivePokedexGridProgress` tile list so header tallies
and unlocked grid tiles always agree (#2290/#2344).

#### Scenario: Same species in two languages

- **WHEN** a species has reviewed `en` and `ja` name cards
- **THEN** it counts once in the active locale's introduced tally, matching the single unlocked tile

#### Scenario: Species in first learning step

- **WHEN** a species has a name card in the active locale with `firstSeen` set and `lastReview` null
- **THEN** it counts as introduced in the header and matches the tile class, detail disclosure, and Stats tallies

### Requirement: Journey line and leg status (baseline)

A non-locked page SHALL show the earliest `firstSeen` across all languages' name cards, a Mastered badge while mastered, and an approximate mastery month when the grade log gives one. Leg status SHALL use the active language via `classifyCard`, and SHALL be hidden under `pretendAllMastered`, with a note when blocked on one leg. All of these look up the page's `speciesId`, not a form's own id.

#### Scenario: Practised in English, viewed in Japanese

- **WHEN** only an `en` name card has `firstSeen`
- **THEN** the first-reviewed date still shows

#### Scenario: No crossing recoverable

- **WHEN** the species is mastered but no date can be derived
- **THEN** the badge shows with no date

#### Scenario: First learning step

- **WHEN** the only name card has `firstSeen` set and a null `lastReview`
- **THEN** the page reads as `learning`, the first-reviewed date shows immediately, and the name leg reads `learning`

#### Scenario: Alternate form page

- **WHEN** the page is for form 10100 and the default form has its own name card
- **THEN** the date and leg rows come from the default form's cards
