## MODIFIED Requirements

### Requirement: Mastered and due count caches (baseline)

Both caches SHALL be local only, per locale, and read as zeros when absent or malformed. With no superuser flag on, `ReviewSession` SHALL write both on mount, due counts after every grade, mastered count after name and reverse grades, and both caches plus `hasHistory` on undo. Each write SHALL fire a synthetic `storage` event. The mastered count SHALL cover the active locale only, derived as in `computeStats`. Due counts SHALL cover every locale, reviews only, not cards reviewed today.

#### Scenario: Progress reset

- **WHEN** a player resets progress
- **THEN** both caches are cleared

#### Scenario: Malformed cache

- **WHEN** the stored value is not an object
- **THEN** every locale reads 0

#### Scenario: Two devices

- **WHEN** another device mastered species and this one pulled them, on Journey
- **THEN** Journey shows the new count and the status bar keeps the old one until Practice mounts

#### Scenario: Grade in one language

- **WHEN** a player grades in `ja`
- **THEN** other locales' mastered counts are preserved

#### Scenario: Language not yet opened here

- **WHEN** the active locale has had no Practice mount on this device
- **THEN** its mastered count reads 0

#### Scenario: Account switch

- **WHEN** the account changes on a shared device
- **THEN** the archive holds these caches per user

#### Scenario: Undo of a mastering grade

- **WHEN** a player undoes the grade that crossed mastery via the Undo button or Cmd/Ctrl+Z
- **THEN** the mastered-count cache immediately reverts to the pre-grade count and notifies same-tab subscribers

#### Scenario: Undo of a due review or first graduation

- **WHEN** a player undoes a due review or the first graduated card in a language
- **THEN** the due-count and has-history caches immediately revert to the pre-grade values and notify same-tab subscribers

#### Scenario: Delayed undo persistence with an intervening grade

- **WHEN** another grade occurs while an earlier undo's persistence (`saveSession` / `removeGradeEntry`) is still in flight (including when the player leaves Practice before undo resolves)
- **THEN** the stale undo does not overwrite the newer grade's caches, daily summary, visible card, persisted session, or undo snapshot, and the queued re-grade still saves and logs its grade so it survives reload
