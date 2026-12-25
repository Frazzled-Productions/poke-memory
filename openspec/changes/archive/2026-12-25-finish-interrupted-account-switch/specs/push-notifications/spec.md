## RENAMED Requirements

- FROM: `### Requirement: Signing out leaves subscriptions in place`
- TO: `### Requirement: Reminders on a browser end when its account does`

## MODIFIED Requirements

### Requirement: Reminders on a browser end when its account does

Signing out SHALL delete the user's `push_subscriptions` row for this browser's endpoint and end the local
subscription. Another account taking over the browser SHALL end the local subscription. Neither SHALL touch
other browsers, wait more than a few seconds, or stop on failure. Account deletion SHALL remove the user's
rows in its D1 batch.

#### Scenario: Sign-out
- **WHEN** a player with reminders on signs out
- **THEN** this browser gets no more of them, their other browsers do, and signing in again shows the toggle off here

#### Scenario: Second account on one device
- **WHEN** a second account signs in where the first never signed out
- **THEN** the local subscription ends, and the first account's row goes when its next reminder is refused by the push service

#### Scenario: Signing out offline
- **WHEN** the row cannot be deleted
- **THEN** the local subscription still ends and the sign-out goes on

#### Scenario: Account deleted
- **WHEN** a subscribed player deletes their account
- **THEN** their rows are gone and another account's row for the same endpoint stays

Cites (planned): `lib/push/subscribe.ts` (`stopRemindersHere`), `lib/auth/actions.ts`, `lib/sync/guardAccountSwitch.ts`, `lib/db/rpc/deleteAccount.ts`; tests `components/auth/accountSwitch.test.tsx`.
