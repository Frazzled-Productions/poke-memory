## ADDED Requirements
### Requirement: Protect additional account actions
Username availability and password changes SHALL use the sign-in IP throttle. Production hashing SHALL fail closed without a salt.

#### Scenario: Missing production salt
- **WHEN** a throttled action lacks its production salt
- **THEN** the request cannot proceed
