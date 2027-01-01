## MODIFIED Requirements

### Requirement: A local reset clears progress but keeps the settings keys and archives (baseline)

`clearLocalProgress` SHALL atomically delete the IndexedDB session, grade log, migration flag and
pending-grade queue first (even after earlier IDB failures, retrying once and reconnecting on success).
If both attempts fail, it SHALL preserve ownership and localStorage and throw. Otherwise it SHALL clear
`poke-memory:` keys except `settings:` and `user-archive:`, keep owner if `keepOwner` is set, and fire
same-tab `storage` events; localStorage errors SHALL NOT block those events.

#### Scenario: Shared device
- **WHEN** a reset runs and another account's archive is on the device
- **THEN** that archive remains

#### Scenario: Who owns what comes next
- **WHEN** a signed-in user resets, or a pull applies their reset from another device
- **THEN** the device is still theirs; after a guest's reset it is nobody's

#### Scenario: Device-level keys go too
- **WHEN** a reset runs with the superuser unlock and a remembered Settings section stored
- **THEN** both are removed, because only the two prefixes are spared

#### Scenario: Offline download
- **WHEN** a reset runs after an offline download
- **THEN** the download date and manifest keys are removed and the files stay in `offline-pack`

#### Scenario: Reset after an IndexedDB failure
- **WHEN** a reset runs on a page where IndexedDB has turned off (per-key or globally), and the page reloads
- **THEN** all four IndexedDB progress keys are deleted and remain absent after reload

#### Scenario: Both IndexedDB deletion attempts fail
- **WHEN** both `idbTryDelete` attempts fail during a reset or account deletion (from Settings or the error boundary) and the page reloads
- **THEN** `clearLocalProgress` rejects, callers surface a localised failure message instead of reporting success or leaking English, and device ownership and localStorage remain intact alongside any surviving IndexedDB data

#### Scenario: Open pages update
- **WHEN** a reset finishes with Stats or Pasture subscribed
- **THEN** they receive `storage` events for both keys and show the empty state without a reload

#### Scenario: Queued grades at a reset
- **WHEN** a reset runs with grades in the pending-grade queue
- **THEN** the queue is in neither localStorage nor IndexedDB

#### Scenario: App closed with a sync tag still registered
- **WHEN** Background Sync fires after a reset
- **THEN** the service worker finds an empty queue and sends nothing
