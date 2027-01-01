## ADDED Requirements

### Requirement: Stale errors from a closed IndexedDB connection never poison the next generation

`lib/idb/db.ts` SHALL advance a monotonic connection generation on `blocking` close or
`__resetForTests()`, ignore stale-generation errors when updating `idbAvailable` / `offKeys`, and
return a per-write outcome (`"ok" | "stale" | "failed" | "skipped"`) from `idbSet`. `saveSession`
SHALL retry once on `"stale"` or return explicit failure without emitting change events if neither
store writes durably.

#### Scenario: Blocking version-change close aborts an in-flight read, write, or delete

- **WHEN** an `idbGet`, `idbSet`, or `idbDelete` is in flight on an open connection, another context triggers a `blocking` version-change close, and the in-flight requests then reject with `InvalidStateError`
- **THEN** `isIdbAvailable(key)` remains `true` for those keys on the new connection generation, `idbSet` returns `"stale"`, and subsequent reads succeed

#### Scenario: saveSession encounters a stale-generation put rejection

- **WHEN** `saveSession` calls `idbSet` and a `blocking` version-change close causes the first put to reject with `"stale"`
- **THEN** `saveSession` retries once on the fresh IndexedDB generation (writing durably to IndexedDB, falling back to `localStorage` if the retry fails on the current generation, or returning `{ ok: false, reason: "unknown" }` with no change events if neither store writes)

#### Scenario: Account-switch recovery under slow async load

- **WHEN** `components/auth/accountSwitch.test.tsx` drives a cut-off or slowed account switch under coverage instrumentation
- **THEN** the test waits deterministically on `AuthProvider` completion (`reload` or `loading === false`) and drains pending `App` session reads before resetting IndexedDB, with zero flakes

Source: `lib/idb/db.ts` (`openAppDb`, `idbGet`, `idbSet`, `idbDelete`, `__resetForTests`), `lib/review/persistence.ts` (`saveSession`), `lib/idb/db.test.ts`, `lib/review/persistence.test.ts`, `components/auth/accountSwitch.test.tsx`.
