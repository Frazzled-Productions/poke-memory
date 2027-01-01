## MODIFIED Requirements

### Requirement: Mastery is species-level with both legs (baseline)

A card SHALL be mastered at `stability >= 21`, not by reps. A species SHALL count as mastered only when its name and reverse cards in the same locale are both mastered. A card SHALL be `locked` only when both `firstSeen` and `lastReview` are null, otherwise `learning` or `mastered`, and Stats tallies (`introduced`, `learning`, `locked`, per-generation, per-type, and per-game) SHALL use `hasBeenSeen`. A species with one leg mastered SHALL be blocked, naming the other.

#### Scenario: Exactly at the gate

- **WHEN** stability is 21.0, or 20.99
- **THEN** 21.0 is mastered and 20.99 is learning

#### Scenario: First learning step

- **WHEN** a card has `firstSeen` set and `lastReview` null
- **THEN** `classifyCard` and `computeSpeciesLegStatuses` classify it as `learning`, and `computeStats` and `computePerGameStats` count it as introduced and learning (not locked) across overall, per-generation, per-type, and per-game tallies

#### Scenario: One leg only

- **WHEN** the name leg is mastered and the reverse is not
- **THEN** the species is not mastered and is blocked on `reverse`

#### Scenario: A leg in another locale

- **WHEN** the reverse leg is mastered only in another locale
- **THEN** the species is not mastered in the active locale

#### Scenario: Superuser flag on

- **WHEN** `pretendAllMastered` is on
- **THEN** every species reads as mastered and none is blocked
