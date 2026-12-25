## 1. Token counting (#2460)

- [x] 1.1 Failing tests first in `lib/streak/tokens.test.ts`: alternating timezones, two days back, corrected clock.
- [x] 1.2 Seeded property test in `lib/streak/streak.invariant.test.ts` over random timezones, days, tokens and review orders.
- [x] 1.3 Count only days later than the last counted one, verified by 1.1 and 1.2.

## 2. Badge saves (#2352)

- [x] 2.1 Failing tests first in `app/stats/page.test.tsx` and `app/journey/page.test.tsx`: a save during the load survives.
- [x] 2.2 One helper reads settings at the save, used by Stats, Journey and Practice, verified by 2.1 and `lib/badges/award.test.ts`.

## 3. Practice on a spend morning (#2351)

- [x] 3.1 Failing tests first in `components/review/StreakBadge.test.tsx`: toast, chip and milestone, and the toast in ja, zh-Hans and zh-Hant.
- [x] 3.2 Read settings after the step, verified by 3.1.
