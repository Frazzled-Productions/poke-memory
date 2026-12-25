## MODIFIED Requirements

### Requirement: Auth state in the browser (baseline, current behaviour)

`AuthProvider` in the root layout SHALL track the Better Auth session (`useSession`) and expose
`{ user, loading, db, accountSwitchFailed }`, with `user` null when signed out and `accountSwitchFailed`
false unless a switch fails. It SHALL expose a user only after `guardAccountSwitch` succeeds, reloading
first if the page holds another account's data. `useAuth` SHALL throw outside the provider.

#### Scenario: No credentials in the build

- **WHEN** the app is built without auth secrets, as in CI, and the session request fails
- **THEN** the app renders as a guest with `loading` false and `accountSwitchFailed` false

#### Scenario: Auth event

- **WHEN** the session ends and the client refetches it
- **THEN** `user` becomes null and `accountSwitchFailed` becomes false

#### Scenario: A second account signs in on the same device

- **WHEN** user B signs in, by either door, on a device holding user A's data
- **THEN** no part of the app sees B until A's data is archived and cleared, the page reloads, and none of A's cards reach B's device copy or cloud

#### Scenario: A second tab

- **WHEN** one tab has made the switch to B and another is still open under A
- **THEN** the second tab reloads once the switch is done, and saves and sends nothing of A's meanwhile

#### Scenario: The previous account's cards cannot be cleared

- **WHEN** deleting A's cards from IndexedDB fails during a switch
- **THEN** `user` stays null, `accountSwitchFailed` becomes true, A's data and ownership stay, nothing is pushed, and the next load tries again

#### Scenario: Offline on load

- **WHEN** the session request fails because the device is offline
- **THEN** `user` is null, `loading` becomes false, `accountSwitchFailed` is false, and local data is not touched

Source: `lib/auth/AuthContext.tsx`, `lib/auth/client.ts`, `app/layout.tsx`; tests
`components/auth/AuthProvider.test.tsx`, `components/auth/accountSwitch.test.tsx`.

## ADDED Requirements

### Requirement: Failed account switch shows the approved notice

When `guardAccountSwitch` or `finishAccountSwitch` fails to archive or clear local storage,
`AccountSwitchErrorBanner` in the root layout SHALL render a `role="alert"` banner with the localised
`auth.accountSwitchFailed` message (English: `"Could not switch accounts on this browser because local
storage could not be cleared. Try again, or clear site data in your browser settings."`). It SHALL render
nothing otherwise.

#### Scenario: Clearing IndexedDB fails during a switch

- **WHEN** user B signs in over user A's local data and deleting A's cards from IndexedDB fails
- **THEN** `AccountSwitchErrorBanner` renders the approved notice in a `role="alert"` region

#### Scenario: Archiving fails during a switch

- **WHEN** archiving A's data fails because IndexedDB does not open, cannot be read, or storage is full
- **THEN** `AccountSwitchErrorBanner` renders the approved notice in a `role="alert"` region

#### Scenario: Cut-off switch fails to clear on reload

- **WHEN** a page loads with a marked archived switch and `finishAccountSwitch` cannot clear IndexedDB
- **THEN** `AccountSwitchErrorBanner` renders the approved notice in a `role="alert"` region

#### Scenario: Switch succeeds or no switch is needed

- **WHEN** a switch succeeds, the same account or a guest signs in, or nobody is signed in normally
- **THEN** `AccountSwitchErrorBanner` renders nothing

#### Scenario: Non-English locale on failed switch

- **WHEN** the locale is `ja`, `zh-Hans` or `zh-Hant` and an account switch fails
- **THEN** `AccountSwitchErrorBanner` renders the translated `auth.accountSwitchFailed` message with no untranslated English leak

#### Scenario: Superuser flag on during failed switch

- **WHEN** any superuser flag is on and an account switch fails
- **THEN** `AccountSwitchErrorBanner` still renders the approved notice

Source: `components/auth/AccountSwitchErrorBanner.tsx`, `app/layout.tsx`, `lib/auth/AuthContext.tsx`,
`messages/{en,ja,zh-Hans,zh-Hant}.json`; tests `components/auth/AccountSwitchErrorBanner.test.tsx`,
`components/auth/AccountSwitchErrorBanner.i18n-leak.test.tsx`, `components/auth/accountSwitch.test.tsx`.
