## MODIFIED Requirements

### Requirement: A local reset clears progress but keeps the settings keys and archives (baseline)

`clearLocalProgress` SHALL remove every localStorage key starting `poke-memory:` except `poke-memory:settings:` and
`poke-memory:user-archive:`, and SHALL atomically delete the IndexedDB session, grade log, migration flag and
pending-grade queue even after an earlier IndexedDB failure, retrying once and reconnecting on success. A localStorage
error SHALL NOT stop those deletes. It SHALL dispatch same-tab `storage` events and keep the owner when `keepOwner` is set.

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

#### Scenario: Open pages update
- **WHEN** a reset finishes with Stats or Pasture subscribed
- **THEN** they receive `storage` events for both keys and show the empty state without a reload

#### Scenario: Queued grades at a reset
- **WHEN** a reset runs with grades in the pending-grade queue
- **THEN** the queue is in neither localStorage nor IndexedDB

#### Scenario: App closed with a sync tag still registered
- **WHEN** Background Sync fires after a reset
- **THEN** the service worker finds an empty queue and sends nothing
