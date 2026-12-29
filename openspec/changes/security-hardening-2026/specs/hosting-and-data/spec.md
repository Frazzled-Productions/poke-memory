## ADDED Requirements
### Requirement: Browser and write protection
Dynamic and static responses SHALL set CSP, DENY framing, nosniff, one year HSTS including subdomains, strict-origin-when-cross-origin and disable camera, microphone, payment, USB and location. The stats badge SHALL redirect query variants to its bare URL. Stored theme sprites SHALL use numeric local PNG paths. Navigation messages SHALL omit queries and fragments.

#### Scenario: Browser navigation
- **WHEN** a page loads with a query
- **THEN** the browser receives all six headers and navigation breadcrumbs omit the query

### Requirement: Bounded database and sync writes
Database and sync writes SHALL require exact Origin, authentication and JSON object bodies. Sync SHALL allow at most 512000 bytes and 500 object cards. Merged settings SHALL fit 128 KiB. Unexpected XX000 errors SHALL return only internal database error as the message.

#### Scenario: Cross-origin write
- **WHEN** a sibling origin posts a session cookie
- **THEN** the route answers 403 before reading the body
