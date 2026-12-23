import { describe, it, expect } from "vitest";
import { computeStreak } from "@/lib/streak/compute";
import {
  DEFAULT_STREAK_PROTECTION,
  EARN_INTERVAL_DAYS,
  MAX_BALANCE,
  MAX_PROTECTION_EVENTS,
  applyProtectionStep,
  effectiveStreakDates,
  validateStreakProtection,
  type StreakProtection,
} from "@/lib/streak/tokens";
import { mergeStreak } from "@/lib/sync/streak";
import { computeLongestStreak } from "@/lib/stats/records";
import { addDaysToIsoDate } from "@/lib/utils/dates";
import { todayString } from "@/lib/review/session";
import { checkProperty, type SeededRng } from "@/lib/testing/property";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ANCHOR_DAY = "2026-06-15";

function shuffleCopy<T>(rng: SeededRng, arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function randomDateList(rng: SeededRng, baseDay: string, spanDays: number, count: number): string[] {
  return Array.from({ length: count }, () =>
    addDaysToIsoDate(baseDay, rng.int(-spanDays, 5)),
  );
}

describe("lib/streak invariants", () => {
  it("computeStreak and computeLongestStreak are order/duplicate-invariant and satisfy streak bounds", () => {
    checkProperty(
      { iterations: 600, seed: 4001 },
      (rng) => {
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-200, 200));
        const rawDates = randomDateList(rng, today, 40, rng.int(0, 35));
        const shuffled = shuffleCopy(rng, rawDates);
        const withDupes = [...shuffled, ...shuffled.slice(0, Math.min(5, shuffled.length))];
        return { today, rawDates, shuffled, withDupes };
      },
      ({ today, rawDates, shuffled, withDupes }) => {
        const s1 = computeStreak(rawDates, today);
        const s2 = computeStreak(shuffled, today);
        const s3 = computeStreak(withDupes, today);

        expect(s1).toBe(s2);
        expect(s1).toBe(s3);

        const longest1 = computeLongestStreak(rawDates);
        const longest2 = computeLongestStreak(withDupes);
        expect(longest1).toBe(longest2);

        const unique = new Set(rawDates);
        expect(s1).toBeGreaterThanOrEqual(0);
        expect(s1).toBeLessThanOrEqual(longest1);
        expect(longest1).toBeLessThanOrEqual(unique.size);

        // Grace window: missing both today and yesterday means streak is 0.
        const yesterday = addDaysToIsoDate(today, -1);
        if (!unique.has(today) && !unique.has(yesterday)) {
          expect(s1).toBe(0);
        }

        // Adding today when yesterday is present and today was absent extends streak by exactly 1.
        if (!unique.has(today) && unique.has(yesterday)) {
          expect(computeStreak([...rawDates, today], today)).toBe(s1 + 1);
        }
      },
    );
  });

  it("mergeStreak is commutative, associative, idempotent, strictly sorted, and deduped", () => {
    checkProperty(
      { iterations: 500, seed: 4002 },
      (rng) => ({
        a: randomDateList(rng, ANCHOR_DAY, 60, rng.int(0, 20)),
        b: randomDateList(rng, ANCHOR_DAY, 60, rng.int(0, 20)),
        c: randomDateList(rng, ANCHOR_DAY, 60, rng.int(0, 20)),
      }),
      ({ a, b, c }) => {
        const ab = mergeStreak(a, b);
        const ba = mergeStreak(b, a);
        expect(ab).toEqual(ba);
        expect(mergeStreak(ab, c)).toEqual(mergeStreak(a, mergeStreak(b, c)));
        expect(mergeStreak(ab, ab)).toEqual(ab);

        // Strictly ascending (implies sorted and deduplicated).
        for (let i = 1; i < ab.length; i++) {
          expect(ab[i - 1] < ab[i]).toBe(true);
        }
        // Monotonic superset of both inputs.
        const mergedSet = new Set(ab);
        for (const d of a) expect(mergedSet.has(d)).toBe(true);
        for (const d of b) expect(mergedSet.has(d)).toBe(true);
      },
    );
  });

  it("applyProtectionStep preserves balance/event bounds, same-day idempotence, and all-or-nothing spend semantics", () => {
    checkProperty(
      { iterations: 500, seed: 4003 },
      (rng) => {
        const startDay = addDaysToIsoDate(ANCHOR_DAY, rng.int(-300, 300));
        const horizon = rng.int(5, 34);
        const initialBalance = rng.int(0, MAX_BALANCE);
        const initialDaysSince = rng.int(0, EARN_INTERVAL_DAYS - 1);
        const activityMask = Array.from({ length: horizon }, () => rng.bool(0.75));
        return { startDay, initialBalance, initialDaysSince, activityMask };
      },
      ({ startDay, initialBalance, initialDaysSince, activityMask }) => {
        let protection: StreakProtection = {
          ...DEFAULT_STREAK_PROTECTION,
          balance: initialBalance,
          daysSinceLastEarn: initialDaysSince,
        };
        const reviewedDates: string[] = [];

        for (let dayIdx = 0; dayIdx < activityMask.length; dayIdx++) {
          const today = addDaysToIsoDate(startDay, dayIdx);
          if (activityMask[dayIdx]) {
            reviewedDates.push(today);
          }

          const beforeSnapshot = structuredClone(protection);
          const reviewedBefore = [...reviewedDates];
          const res = applyProtectionStep(protection, reviewedDates, today);

          // Pure: inputs are never mutated.
          expect(protection).toEqual(beforeSnapshot);
          expect(reviewedDates).toEqual(reviewedBefore);

          const next = res.protection;

          // Hard bounds on balance, counter, and event history cap.
          expect(Number.isInteger(next.balance)).toBe(true);
          expect(next.balance).toBeGreaterThanOrEqual(0);
          expect(next.balance).toBeLessThanOrEqual(MAX_BALANCE);
          expect(Number.isInteger(next.daysSinceLastEarn)).toBe(true);
          expect(next.daysSinceLastEarn).toBeGreaterThanOrEqual(0);
          expect(next.daysSinceLastEarn).toBeLessThan(EARN_INTERVAL_DAYS);
          expect(next.protectionEvents.length).toBeLessThanOrEqual(MAX_PROTECTION_EVENTS);

          // spendDates is strictly ascending and monotonic (never drops prior spends).
          for (let i = 1; i < next.spendDates.length; i++) {
            expect(next.spendDates[i - 1] < next.spendDates[i]).toBe(true);
          }
          const nextSpendSet = new Set(next.spendDates);
          for (const d of protection.spendDates) {
            expect(nextSpendSet.has(d)).toBe(true);
          }

          // When a spend occurred, the gap bridged is 1..MAX_BALANCE days and the
          // streak is genuinely alive on `today`.
          const addedSpends = next.spendDates.length - protection.spendDates.length;
          if (res.spent) {
            expect(addedSpends).toBeGreaterThanOrEqual(1);
            expect(addedSpends).toBeLessThanOrEqual(MAX_BALANCE);
            const eff = effectiveStreakDates(reviewedDates, next.spendDates);
            expect(computeStreak(eff, today)).toBeGreaterThan(0);
          } else {
            expect(addedSpends).toBe(0);
          }

          // Same-day idempotence: re-running with the same inputs is a no-op.
          const repeat = applyProtectionStep(next, reviewedDates, today);
          expect(repeat.earned).toBe(false);
          expect(repeat.spent).toBe(false);
          expect(repeat.protection).toEqual(next);

          protection = next;
        }
      },
    );
  });

  it("tokens and streaks hold up across random timezone changes, protection states and review orders (#2460)", () => {
    // Earliest and latest zones on Earth plus odd offsets and daylight saving.
    const ZONES = [
      "Pacific/Kiritimati",
      "Pacific/Auckland",
      "Asia/Kathmandu",
      "Europe/London",
      "UTC",
      "America/Los_Angeles",
      "Pacific/Pago_Pago",
      "Etc/GMT+12",
    ] as const;
    const MINUTE = 60_000;
    let awardsSeen = 0;
    let spendsSeen = 0;
    let backwardStepsSeen = 0;

    checkProperty(
      { iterations: 300, seed: 2460 },
      (rng) => {
        const steps = rng.int(20, 90);
        // Near-certain reviewing reaches the 30-day award; patchier runs spend.
        const reviewProb = rng.pick([0.6, 0.9, 1]);
        const switchProb = rng.pick([0.1, 0.5, 1]);
        return {
          start: Date.UTC(2026, rng.int(0, 11), rng.int(1, 28), rng.int(0, 23)),
          balance: rng.int(0, MAX_BALANCE),
          counter: rng.int(0, EARN_INTERVAL_DAYS - 1),
          steps: Array.from({ length: steps }, () => ({
            gapMinutes: rng.bool(0.5) ? rng.int(5, 120) : rng.int(600, 2200),
            zone: rng.bool(switchProb) ? rng.pick(ZONES) : null,
            reviews: rng.bool(reviewProb),
            // A review from another device arriving late, out of order.
            lateReviewDaysAgo: rng.bool(0.1) ? rng.int(1, 6) : null,
          })),
        };
      },
      ({ start, balance, counter, steps }) => {
        let protection: StreakProtection = {
          ...DEFAULT_STREAK_PROTECTION,
          balance,
          daysSinceLastEarn: counter,
        };
        const reviewed = new Set<string>();
        let now = start;
        let zone: string = "UTC";
        let counterResets = 0;
        let previousDay = "";

        for (const step of steps) {
          now += step.gapMinutes * MINUTE;
          zone = step.zone ?? zone;
          const today = todayString(new Date(now), zone);
          if (today < previousDay) backwardStepsSeen++;
          previousDay = today;
          if (step.reviews) reviewed.add(today);
          if (step.lateReviewDaysAgo !== null) {
            reviewed.add(addDaysToIsoDate(today, -step.lateReviewDaysAgo));
          }
          const dates = [...reviewed];
          const streakBefore = computeStreak(
            effectiveStreakDates(dates, protection.spendDates),
            today,
          );

          const result = applyProtectionStep(protection, dates, today);
          const next = result.protection;

          // Every counted day is a distinct reviewed day: 30 of them per award.
          if (next.daysSinceLastEarn === 0 && protection.daysSinceLastEarn === EARN_INTERVAL_DAYS - 1) {
            counterResets++;
          }
          expect(counterResets * EARN_INTERVAL_DAYS + next.daysSinceLastEarn).toBeLessThanOrEqual(
            counter + reviewed.size,
          );

          // Tokens only move by an award or a recorded spend.
          const spends = next.spendDates.length - protection.spendDates.length;
          expect(next.balance).toBe(protection.balance + (result.earned ? 1 : 0) - spends);
          expect(next.balance).toBeGreaterThanOrEqual(0);
          expect(next.balance).toBeLessThanOrEqual(MAX_BALANCE);
          for (const d of protection.spendDates) expect(next.spendDates).toContain(d);

          // A timezone change never un-counts a day, and a step never costs streak.
          if (protection.lastEarnCheckDate !== null) {
            expect(next.lastEarnCheckDate! >= protection.lastEarnCheckDate).toBe(true);
          }
          expect(
            computeStreak(effectiveStreakDates(dates, next.spendDates), today),
          ).toBeGreaterThanOrEqual(streakBefore);

          const repeat = applyProtectionStep(next, dates, today);
          expect(repeat.protection).toEqual(next);

          if (result.earned) awardsSeen++;
          spendsSeen += spends;
          protection = next;
        }
      },
    );

    // The generator must reach the cases the property is about.
    expect(awardsSeen).toBeGreaterThan(20);
    expect(spendsSeen).toBeGreaterThan(20);
    expect(backwardStepsSeen).toBeGreaterThan(100);
  });

  it("validateStreakProtection never throws on malformed inputs and is idempotent", () => {
    checkProperty(
      { iterations: 600, seed: 4004 },
      (rng) => {
        const shape = rng.int(0, 4);
        if (shape === 0) return rng.pick([null, undefined, 0, -5, "bad", true, []]);
        const maybeDates = Array.from({ length: rng.int(0, 6) }, () =>
          rng.pick([
            "2026-05-01",
            "2026-05-03",
            "2026-05-01",
            "not-a-date",
            "2026-5-1",
            42,
            null,
          ]),
        );
        const maybeEvents = Array.from({ length: rng.int(0, 5) }, () =>
          rng.pick([
            null,
            "bad",
            { date: "2026-05-01", kind: "earned" },
            { date: "2026-05-02", kind: "spent" },
            { date: "2026-05-03", kind: "earned-and-spent" },
            { date: "2026-05-04", kind: "unknown" },
            { date: "bad-date", kind: "earned" },
          ]),
        );
        return {
          balance: rng.pick([-10, -1, 0, 1, 2, 3, 4, 99, 1.5, Number.NaN, "2", null]),
          spendDates: rng.bool(0.8) ? maybeDates : "invalid",
          daysSinceLastEarn: rng.pick([-3, 0, 15, 29, 40, 1.2, Number.NaN, "5"]),
          lastEarnCheckDate: rng.pick([null, "2026-05-01", "bad", 123]),
          protectionEvents: rng.bool(0.8) ? maybeEvents : null,
          lastAcknowledgedProtectionEventDate: rng.pick([null, "2026-05-01", "invalid"]),
        };
      },
      (raw) => {
        const validated = validateStreakProtection(raw);

        expect(Number.isInteger(validated.balance)).toBe(true);
        expect(validated.balance).toBeGreaterThanOrEqual(0);
        expect(validated.balance).toBeLessThanOrEqual(MAX_BALANCE);

        expect(Number.isInteger(validated.daysSinceLastEarn)).toBe(true);
        expect(validated.daysSinceLastEarn).toBeGreaterThanOrEqual(0);

        for (let i = 0; i < validated.spendDates.length; i++) {
          expect(validated.spendDates[i]).toMatch(ISO_DATE_RE);
          if (i > 0) expect(validated.spendDates[i - 1] < validated.spendDates[i]).toBe(true);
        }
        if (validated.lastEarnCheckDate !== null) {
          expect(validated.lastEarnCheckDate).toMatch(ISO_DATE_RE);
        }
        if (validated.lastAcknowledgedProtectionEventDate !== null) {
          expect(validated.lastAcknowledgedProtectionEventDate).toMatch(ISO_DATE_RE);
        }
        for (const ev of validated.protectionEvents) {
          expect(ev.date).toMatch(ISO_DATE_RE);
          expect(["earned", "spent", "earned-and-spent"]).toContain(ev.kind);
        }

        // Idempotence: validating an already-validated object yields an equal object.
        expect(validateStreakProtection(validated)).toEqual(validated);
      },
    );
  });
});
