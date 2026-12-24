## MODIFIED Requirements

### Requirement: Progress on both sides asks the player to pick one (baseline, current behaviour)

With local reviewed cards and at least one cloud row, reviewed or not, the page SHALL show a picker
with the reviewed card, streak and grade counts and the latest review date for each side, whoever
owns the device's data and however close the two sides are. "Keep local" SHALL push cards and,
best-effort, settings, regional prefs, streak and grade log. "Keep cloud" SHALL apply the cloud
state. Both SHALL stamp `ownerUserId`, but a "Keep cloud" that cannot save SHALL change nothing.

#### Scenario: Cloud rows but no cloud reviews

- **WHEN** local has reviewed cards and every cloud row has a null `last_review`
- **THEN** the picker shows with 0 reviewed cards on the cloud side

#### Scenario: Same player returns to the same device

- **WHEN** a player whose `ownerUserId` is on this device signs in again by OAuth and both sides have reviewed cards
- **THEN** the picker shows

#### Scenario: Cloud streak read fails

- **WHEN** the streak or grade log read fails
- **THEN** that cloud count shows 0, and "Keep cloud" leaves the local copy in place

#### Scenario: Keep cloud fails

- **WHEN** applying the cloud state throws, or the cards or settings cannot be saved
- **THEN** the error screen shows, this device keeps what it had, and Retry offers the choice again, without a reload

#### Scenario: This device's cards were hidden by an earlier failed read

- **WHEN** a guest with reviews signs in on a page where an earlier read of them failed
- **THEN** the error screen shows before the cloud is applied or `ownerUserId` is stamped, and Retry offers the choice with the guest's cards

#### Scenario: Keep local fails

- **WHEN** the card push fails
- **THEN** the warning screen shows and `ownerUserId` is still stamped

#### Scenario: Japanese locale

- **WHEN** the locale is `ja`
- **THEN** the headings, explanation and button labels stay in hard-coded English, and only the counts are translated. On the loading screen the `aria-label` is translated and the visible text is not; the error and push-warning screens are hard-coded English

#### Scenario: Superuser flag on

- **WHEN** any superuser flag is on and the picker shows
- **THEN** "Keep local" is replaced by a disabled "Sync paused (superuser)" button

Source: `app/auth/callback-complete/page.tsx:195-226`, `app/auth/callback-complete/page.tsx:302-390`,
`app/auth/callback-complete/page.tsx:431-468`, `app/auth/callback-complete/page.tsx:514-534`,
`app/auth/callback-complete/page.tsx:125`, `app/auth/callback-complete/page.tsx:392-429`;
tests `app/auth/callback-complete/page.test.tsx:326-406`, `e2e/auth.spec.ts:78`.

