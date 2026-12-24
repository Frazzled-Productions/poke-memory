## MODIFIED Requirements

### Requirement: Tokens are earned for sustained reviewing (baseline)

When today is a streak date later than `lastEarnCheckDate`, or more than 2 days before it (a corrected clock), the step SHALL add one to `daysSinceLastEarn`, first resetting it to 0 if any day strictly between the two is neither a review day nor a spend day. At `EARN_INTERVAL_DAYS` (30) it SHALL add one token, capped at `MAX_BALANCE` (3), and reset the counter to 0. `earned` SHALL be true only when the balance rose.

#### Scenario: Earning at the threshold

- **WHEN** the counter reaches 30
- **THEN** a token is earned and the counter resets (`lib/streak/tokens.test.ts:114`)

#### Scenario: At the cap

- **WHEN** the balance is 3 and the counter reaches 30
- **THEN** the balance stays 3, the counter resets and `earned` is false, so no event is recorded (`lib/streak/tokens.test.ts:125`)

#### Scenario: Run several times in a day

- **WHEN** the step runs twice on one date
- **THEN** the counter moves once (`lib/streak/tokens.test.ts:106`, `lib/streak/runProtection.test.ts:141`)

#### Scenario: The timezone alternates across the date line

- **WHEN** checks alternate between `Pacific/Kiritimati` and `America/Los_Angeles` over two reviewed dates
- **THEN** each date counts at most once and no token is earned

#### Scenario: A wrong clock is corrected

- **WHEN** `lastEarnCheckDate` is years ahead of today and today is reviewed
- **THEN** the day counts, `lastEarnCheckDate` becomes today, and the balance is kept

#### Scenario: A broken run

- **WHEN** the player reviews again after an unbridged missed day
- **THEN** the counter restarts at 1 (`lib/streak/tokens.test.ts:147`)

#### Scenario: A bridged run

- **WHEN** the missed days were bridged by a spend
- **THEN** the counter carries on (`lib/streak/tokens.test.ts:170`, `:507`)

Source: `lib/streak/tokens.ts:31`, `lib/streak/tokens.ts:34`, `lib/streak/tokens.ts:321-353`, `lib/streak/tokens.ts:451-463`.

### Requirement: A toast reports a token change once per visit (baseline)

`StreakBadge` SHALL show one `ProtectionToast` for the first pass in a page visit whose step earned, spent or did both, and SHALL ignore later changes in that visit. The toast SHALL use `role="status"`, dismiss after 5000 ms or on a tap, and give the streak figure for a spend or a combined event. The figure SHALL include days the step has just bridged. Under `forceTokenToast` the earn toast SHALL show once with no real event, and the flag SHALL clear on dismissal.

#### Scenario: Each kind

- **WHEN** a step earns, spends or does both
- **THEN** one toast shows for that kind (`components/review/StreakBadge.test.tsx:165`, `:263`, `:297`)

#### Scenario: A later event in the same visit

- **WHEN** another streak event fires after a toast
- **THEN** no second toast shows (`components/review/StreakBadge.test.tsx:230`)

#### Scenario: At the cap

- **WHEN** an earn at the cap adds nothing
- **THEN** no toast shows (`components/review/StreakBadge.test.tsx:326`)

#### Scenario: A spend on mount

- **WHEN** the step spends a token during the first pass on Practice
- **THEN** the toast, the mobile chip and any milestone reached use the bridged streak at once, in every locale

#### Scenario: Force flag

- **WHEN** `forceTokenToast` is on
- **THEN** the earn toast shows once and the flag clears on dismissal (`components/review/StreakBadge.test.tsx:601`, `:617`)

Source: `components/review/StreakBadge.tsx:66`, `components/review/StreakBadge.tsx:77-90`, `components/review/StreakBadge.tsx:101-139`, `components/review/StreakBadge.tsx:168-176`, `components/review/ProtectionToast.tsx:20`, `components/review/ProtectionToast.tsx:36-59`.

### Requirement: The Stats page loads local data, then overlays the cloud (baseline)

The client page SHALL show a skeleton until a snapshot exists, then the Accuracy, Activity, Progress, Languages and Scheduling sections, charts loading lazily. It SHALL read settings, session and grade log locally, save the session when hydration heals a card, recompute on storage version changes, and silently award badges unless a superuser flag is on. For a signed-in player with no flag on, it SHALL then replace card state in memory with `applyCloudAuthoritative`, without saving.

#### Scenario: Signed in

- **WHEN** a user is signed in
- **THEN** the sync line shows, and a restore link when no superuser flag is on (`app/stats/page.tsx:437-446`, `:454-464`)

#### Scenario: Loading

- **WHEN** the page opens
- **THEN** the skeleton shows, then the section headings (`app/stats/page.test.tsx:325`)

#### Scenario: Guest

- **WHEN** no user is signed in
- **THEN** local data is used, the nudge shows unless `pretendAllMastered` is on, and no cloud read happens (`app/stats/page.tsx:336`, `:466`)

#### Scenario: Cloud read fails while offline

- **WHEN** `pullSession` throws or returns null
- **THEN** local cards stay (`app/stats/page.tsx:339`, `:349-351`)

#### Scenario: Grades not yet pushed

- **WHEN** this device holds grades the cloud lacks
- **THEN** card figures omit them while grade-log charts include them (looks wrong: #2274)

#### Scenario: A retroactive badge on the same load as a token change

- **WHEN** the protection step changes state and the same load awards a badge
- **THEN** both are kept, as is any other setting saved while the page was loading (`lib/badges/award.ts`)

#### Scenario: A non-English locale

- **WHEN** the page renders in Japanese
- **THEN** section headings are translated (`app/stats/page.test.tsx:380`), but parts of the charts are not (looks wrong: #2278)

Source: `app/stats/page.tsx:124-138`, `app/stats/page.tsx:247-356`, `app/stats/page.tsx:437-473`, `app/stats/page.tsx:475-591`, `lib/sync/cloud.ts:727-741`.

