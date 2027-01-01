## 1. Root-cause fix and deterministic synchronisation

- [x] 1.1 Guard `offKeys.add(key)` and `openAppDb` failure state updates in `lib/idb/db.ts` with a monotonic `dbGeneration` counter incremented on `blocking()` and `__resetForTests()`, return per-write outcomes (`"ok" | "stale" | "failed" | "skipped"`) from `idbSet`, and update `saveSession` (`lib/review/persistence.ts`) to retry once on `"stale"` or fail explicitly with no change events when neither store saves; verified by RED-before-GREEN tests in `lib/idb/db.test.ts` and `lib/review/persistence.test.ts`.
- [x] 1.2 Replace all fixed `setTimeout` waits in `components/auth/accountSwitch.test.tsx` with deterministic `waitFor` waits on `AuthProvider` completion (`reload` or `useAuth().loading === false`), drain `App`'s `loadSession()` (`pendingAppRead`) before closing IndexedDB in `nextLoad` / `beforeEach` / `afterEach`, and add a 50 ms slow-switch regression test.

## 2. Verification, OpenSpec, and changelog

- [x] 2.1 Verify 5 consecutive `--coverage` runs of `components/auth/accountSwitch.test.tsx` plus a parallel `components/auth/` + `components/sync/` coverage run pass with 0 flakes.
- [x] 2.2 Add changelog fragment `changelog.d/unreleased/2507-account-switch-flake.md` (`kind: fixed`).
- [x] 2.3 Run `openspec validate fix-account-switch-flake-2507 --strict`, local mutation checks (returning `"ok"` on stale `idbSet` failure killed by 4 tests; skipping `outcome === "ok"` in `saveSession` killed by repeated-stale-abort test; both reverted), `npm run lint`, `npm run typecheck`, Vitest (`lib/idb/db.test.ts`, `lib/idb/db.invariant.test.ts`, `lib/review/persistence.test.ts`, `components/auth/accountSwitch.test.tsx`), 100% diff coverage, Knip, jscpd, gitleaks, and em-dash check (0 em dashes).
