## MODIFIED Requirements

### Requirement: Silent retroactive award (baseline)

Journey and Stats SHALL each run the same check on load against local cards in the active locale,
with no toast, and only with no superuser flag on. The save SHALL add to the settings stored at that
moment, not to a copy read earlier in the load. The check is idempotent, so running on both is safe.
Earned ids from before the check SHALL show if a flag is on.

#### Scenario: Fresh pull brings mastery in

- **WHEN** a load finds a met, unearned badge
- **THEN** it is saved with the current time and appears at once, with no toast

#### Scenario: Another save lands during the load

- **WHEN** a token spend or a pull saves settings after the page read them and before the badge save
- **THEN** both changes are kept

#### Scenario: Superuser flag on

- **WHEN** any flag is on
- **THEN** nothing is saved and the stored earned ids are shown

Source: `app/journey/page.tsx:471`, `app/journey/page.tsx:480`, `app/journey/page.tsx:488`, `app/journey/page.tsx:494`, `app/stats/page.tsx:315`, `app/stats/page.tsx:332`.

### Requirement: Award on the grade that crosses mastery (baseline)

After a grade, the app SHALL run the award check in a macrotask only when the graded card crossed the
gate, is a name card, and no superuser flag is on. It SHALL use the graded card's locale, add new
badges with an `earnedAt` to the settings stored at that moment and queue a toast, and SHALL skip if the
session has unmounted. Looks wrong: when the reverse card completes the species the check does not run,
so that badge has no toast and arrives later through the silent check (#2282).

#### Scenario: Name card completes the species

- **WHEN** a name-card grade crosses the gate and the reverse card is already mastered
- **THEN** any completed badge is saved and its toast shows

#### Scenario: The same grade earns a token

- **WHEN** a grade both earns a protection token and completes a badge
- **THEN** both are kept

#### Scenario: Reverse card completes the species

- **WHEN** a reverse-card grade crosses the gate and the name card is already mastered
- **THEN** no check runs and no toast shows

#### Scenario: Superuser flag on

- **WHEN** any flag is on
- **THEN** no badge is awarded

Source: `components/review/ReviewSession.tsx:2666`, `components/review/ReviewSession.tsx:2670`, `components/review/ReviewSession.tsx:3033`, `components/review/ReviewSession.tsx:3042`, `components/review/ReviewSession.tsx:3044`, `components/review/ReviewSession.tsx:3062`.

