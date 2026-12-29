# competitive-cards Specification

## Purpose
Practise competitive matchups from the Pokédex without altering review history.

## Requirements

### Requirement: Competitive practice
The Pokédex SHALL offer three localised, repeatable practice decks with answer feedback.

#### Scenario: Dual-type traps
- **WHEN** a player answers a chart question
- **THEN** the reveal multiplies the two defensive factors

#### Scenario: Ability override
- **WHEN** a player answers an ability question
- **THEN** the reveal explains the change from chart damage

#### Scenario: Speed tiers
- **WHEN** a player chooses the faster species
- **THEN** both base and maximum level 50 Speed values appear
