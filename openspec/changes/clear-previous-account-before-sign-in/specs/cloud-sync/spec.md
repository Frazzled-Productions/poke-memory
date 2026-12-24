## MODIFIED Requirements

### Requirement: Switching account on a device (baseline)

Before the app is given the new user, `guardAccountSwitch` SHALL compare `ownerUserId` with the incoming user. Null
or equal does nothing. On a different user it SHALL archive the outgoing state, clear its local data
(settings included, device-level keys and archives kept), restore the incoming user's archive, and stamp
fresh cursors unless the archive restored that owner. If clearing fails, no pull or push SHALL run.
Open item held in ops #417.

#### Scenario: Guest signs in

- **WHEN** `ownerUserId` is null
- **THEN** the guard does nothing and the sign-in callback stamps the owner

#### Scenario: Returning user on a shared device

- **WHEN** user A signs in after user B, and A has an archive
- **THEN** B is archived, A's data and cursors are restored, and the pull continues from them

#### Scenario: Grades of the previous user still queued

- **WHEN** user B signs in while user A's grades wait in the pending queue
- **THEN** they are archived with A and never pushed as B

#### Scenario: Archive fails

- **WHEN** `archiveUserData` fails
- **THEN** a warning is logged and the switch continues (#2208)

Source: `lib/sync/guardAccountSwitch.ts:66`, `lib/sync/guardAccountSwitch.ts:109`, `lib/sync/guardAccountSwitch.ts:114`, `lib/sync/guardAccountSwitch.ts:120`, `lib/sync/guardAccountSwitch.ts:130`, `lib/sync/guardAccountSwitch.ts:139`, `lib/sync/guardAccountSwitch.ts:171`, `lib/storage/userArchive.ts:90`, `lib/storage/userArchive.ts:145`, `lib/sync/guardAccountSwitch.test.ts:135`, `lib/sync/guardAccountSwitch.test.ts:214`, `lib/sync/integration/account-switch.test.ts`.

