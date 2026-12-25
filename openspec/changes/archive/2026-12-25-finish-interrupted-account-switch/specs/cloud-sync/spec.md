## ADDED Requirements

### Requirement: Reset and account deletion name the account they mean

`reset_all_progress` and `delete_account` SHALL be sent with the user the page belongs to as `p_user_id`.
The server SHALL refuse them with 403 and code 42501 when that is not the session user, and SHALL still
accept a call that names nobody, from an older client.

#### Scenario: A tab left open under another account

- **WHEN** A's open tab asks for a reset and the browser's session is B's
- **THEN** nothing of B's is deleted and the reset reports `cloud-reset-failed`

Source (planned): `lib/db/gateway.ts`, `lib/sync/reset.ts`, `lib/sync/deleteAccount.ts`; tests
`lib/db/gateway.test.ts`, `lib/db/crossUser.test.ts`.
