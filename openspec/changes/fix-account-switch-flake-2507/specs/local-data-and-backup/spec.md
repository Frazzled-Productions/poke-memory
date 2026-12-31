## ADDED Requirements

### Requirement: Stale errors from a closed IndexedDB connection never poison the next generation

`lib/idb/db.ts` SHALL track a monotonic connection generation that advances whenever the open
connection is closed by a `versionchange` `blocking` event or `__resetForTests()`. Errors caught by
`openAppDb`, `idbGet`, `idbSet`, or `idbDelete` from an earlier generation SHALL NOT flip
`idbAvailable` or add keys to `offKeys` for the current generation.

#### Scenario: Blocking version-change close aborts an in-flight read, write, or delete

- **WHEN** an `idbGet`, `idbSet`, or `idbDelete` is in flight on an open connection, another context triggers a `blocking` version-change close, and the in-flight requests then reject with `InvalidStateError`
- **THEN** `isIdbAvailable(key)` remains `true` for those keys on the new connection generation and subsequent reads succeed

#### Scenario: Account-switch recovery under slow async load

- **WHEN** `components/auth/accountSwitch.test.tsx` drives a cut-off or slowed account switch under coverage instrumentation
- **THEN** the test waits deterministically on `AuthProvider` completion (`reload` or `loading === false`) and drains pending `App` session reads before resetting IndexedDB, with zero flakes

Source: `lib/idb/db.ts` (`openAppDb`, `idbGet`, `idbSet`, `idbDelete`, `__resetForTests`), `lib/idb/db.test.ts`, `components/auth/accountSwitch.test.tsx`.
