import { describe, it, expect } from "vitest";
import {
  initialReviewState,
  isFsrsInvalidState,
  nextReview,
  type Grade,
  type ReviewState,
} from "@/lib/srs/scheduler";
import {
  GRAD_INTERVAL_EASY,
  GRAD_INTERVAL_GOOD,
  learningStepsFor,
  relearningStepsFor,
} from "@/lib/srs/constants";
import { previewIntervals } from "@/lib/srs/intervalPreview";
import { checkProperty, type SeededRng } from "@/lib/testing/property";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_GRADES: readonly Grade[] = [1, 2, 4, 5];
const RETENTION_CHOICES = [undefined, 0.8, 0.85, 0.9, 0.95, 0.97] as const;

function randomUtcDate(rng: SeededRng, minYear = 2024, maxYear = 2028): Date {
  const start = Date.UTC(minYear, 0, 1);
  const end = Date.UTC(maxYear, 11, 31);
  const days = Math.floor((end - start) / 86_400_000);
  const offset = rng.int(0, days);
  const msInDay = rng.int(0, 86_399) * 1000;
  return new Date(start + offset * 86_400_000 + msInDay);
}

function advanceDate(base: Date, days: number, rng: SeededRng): Date {
  const msOffset = days * 86_400_000 + rng.int(0, 43_200) * 1000;
  return new Date(base.getTime() + msOffset);
}

describe("lib/srs/scheduler invariants", () => {
  it("preserves state-machine validity, finiteness, and monotonicity across multi-step grade histories", () => {
    checkProperty(
      { iterations: 500, seed: 1001 },
      (rng) => {
        const startDate = randomUtcDate(rng, 2025, 2026);
        const retentionTarget = rng.pick(RETENTION_CHOICES);
        const stepCount = rng.int(1, 10);
        const steps = Array.from({ length: stepCount }, () => ({
          grade: rng.pick(VALID_GRADES),
          dayDelta: rng.int(0, 30),
          extraMs: rng.int(0, 43_200) * 1000,
        }));
        return { startDate: startDate.toISOString(), retentionTarget, steps };
      },
      ({ startDate, retentionTarget, steps }) => {
        let now = new Date(startDate);
        let state: ReviewState = initialReviewState(now);
        let seenFirst: string | null = null;

        for (const step of steps) {
          now = new Date(now.getTime() + step.dayDelta * 86_400_000 + step.extraMs);
          const today = now.toISOString().slice(0, 10);
          const snapshotBefore = structuredClone(state);

          const next = nextReview(state, step.grade, now, { retentionTarget });

          // Pure: input state is never mutated.
          expect(state).toEqual(snapshotBefore);

          // Date and numeric finiteness invariants.
          expect(next.dueDate).toMatch(ISO_DATE_RE);
          // Graduated transitions and lapses must never schedule dueDate in the past.
          // In-step learning touches leave dueDate untouched and track timing via stepStartedAt.
          if (next.learningStep === null) {
            expect(next.dueDate >= today).toBe(true);
          } else if (state.learningStep === null && state.lastReview !== null && step.grade === 1) {
            expect(next.dueDate).toBe(today);
          }
          expect(Number.isFinite(next.stability)).toBe(true);
          expect(Number.isFinite(next.difficulty)).toBe(true);
          expect(Number.isFinite(next.scheduledDays)).toBe(true);
          expect(Number.isFinite(next.elapsedDays)).toBe(true);
          expect(next.scheduledDays).toBeGreaterThanOrEqual(0);
          expect(next.reps).toBeGreaterThanOrEqual(state.reps);
          expect(next.lapses).toBeGreaterThanOrEqual(state.lapses);

          // firstSeen is stamped on first grade and never overwritten afterwards.
          expect(next.firstSeen).not.toBeNull();
          if (seenFirst === null) {
            seenFirst = next.firstSeen;
          } else {
            expect(next.firstSeen).toBe(seenFirst);
          }

          // learningStep and stepStartedAt are always null/non-null together.
          expect(next.learningStep === null).toBe(next.stepStartedAt === null);

          // Once graduated (lastReview !== null), FSRS fields must stay within valid bounds.
          if (next.lastReview !== null) {
            expect(next.lastReview).toMatch(ISO_DATE_RE);
            if (state.lastReview !== null) {
              expect(next.lastReview >= state.lastReview).toBe(true);
            }
            expect(isFsrsInvalidState(next)).toBe(false);
          }

          // In-step learning index must stay within the active ladder bounds.
          if (next.learningStep !== null) {
            const ladder =
              next.lastReview === null
                ? learningStepsFor(next.difficulty)
                : relearningStepsFor(next.difficulty);
            expect(next.learningStep).toBeGreaterThanOrEqual(0);
            expect(next.learningStep).toBeLessThan(ladder.length);
          }

          state = next;
        }
      },
    );
  });

  it("heals arbitrary corrupted FSRS states without propagating NaN or out-of-range bounds", () => {
    const badNumbers = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -100,
      -0.01,
      0,
      1e-6,
      0.5,
      10.5,
      999,
    ] as const;

    checkProperty(
      { iterations: 500, seed: 1002 },
      (rng) => {
        const now = randomUtcDate(rng, 2025, 2027);
        const today = now.toISOString().slice(0, 10);
        const graduated = rng.bool(0.6);
        const stability = rng.pick(badNumbers);
        const difficulty = rng.pick(badNumbers);
        const grade = rng.pick(VALID_GRADES);
        const state: ReviewState = {
          ...initialReviewState(now),
          stability,
          difficulty,
          reps: rng.int(0, 15),
          lapses: rng.int(0, 5),
          fsrsState: rng.pick(["new", "learning", "review", "relearning"] as const),
          dueDate: today,
          lastReview: graduated ? today : null,
          firstSeen: graduated ? today : null,
          learningStep: graduated ? null : rng.bool(0.5) ? 0 : null,
          stepStartedAt: null,
        };
        if (state.learningStep !== null) {
          state.stepStartedAt = now.getTime() - 60_000;
        }
        return { state, grade, nowIso: now.toISOString() };
      },
      ({ state, grade, nowIso }) => {
        const now = new Date(nowIso);
        const next = nextReview(state, grade, now);
        expect(next.dueDate).toMatch(ISO_DATE_RE);
        expect(Number.isFinite(next.scheduledDays)).toBe(true);
        // Whenever FSRS ran (graduated card or graduating grade), the output
        // must be fully healed into valid FSRS bounds.
        if (next.lastReview !== null && (state.learningStep === null || grade === 4 || grade === 5)) {
          expect(isFsrsInvalidState(next)).toBe(false);
        }
      },
    );
  });

  it("orders graduated intervals monotonically across Hard, Good, and Easy, and lapses on Again", () => {
    checkProperty(
      { iterations: 500, seed: 1003 },
      (rng) => {
        const start = randomUtcDate(rng, 2025, 2026);
        const retentionTarget = rng.pick(RETENTION_CHOICES);
        // Graduate a fresh card via Easy, then run 0..5 graduated Good/Hard/Easy reviews.
        let now = start;
        let state = nextReview(initialReviewState(now), 5, now, { retentionTarget });
        const warmup = rng.int(0, 5);
        for (let i = 0; i < warmup; i++) {
          now = advanceDate(now, rng.int(1, 20), rng);
          state = nextReview(state, rng.pick([2, 4, 5] as const), now, { retentionTarget });
        }
        const evalNow = advanceDate(now, rng.int(1, 40), rng);
        return { state, evalIso: evalNow.toISOString(), retentionTarget };
      },
      ({ state, evalIso, retentionTarget }) => {
        const now = new Date(evalIso);
        const today = evalIso.slice(0, 10);

        const afterAgain = nextReview(state, 1, now, { retentionTarget });
        const afterHard = nextReview(state, 2, now, { retentionTarget });
        const afterGood = nextReview(state, 4, now, { retentionTarget });
        const afterEasy = nextReview(state, 5, now, { retentionTarget });

        // Again lapses into relearning step 0, due today, incrementing lapses.
        expect(afterAgain.learningStep).toBe(0);
        expect(afterAgain.dueDate).toBe(today);
        expect(afterAgain.lapses).toBe(state.lapses + 1);

        // Passing grades stay graduated and order intervals Hard <= Good <= Easy.
        expect(afterHard.learningStep).toBeNull();
        expect(afterGood.learningStep).toBeNull();
        expect(afterEasy.learningStep).toBeNull();
        expect(afterHard.scheduledDays).toBeLessThanOrEqual(afterGood.scheduledDays);
        expect(afterGood.scheduledDays).toBeLessThanOrEqual(afterEasy.scheduledDays);
        expect(afterHard.dueDate <= afterGood.dueDate).toBe(true);
        expect(afterGood.dueDate <= afterEasy.dueDate).toBe(true);

        // Determinism check: repeating the same call gives identical output.
        expect(nextReview(state, 4, now, { retentionTarget })).toEqual(afterGood);

        // previewIntervals always produces valid formatted labels for all four grades.
        const preview = previewIntervals(state, now, { retentionTarget });
        for (const g of VALID_GRADES) {
          expect(preview[g]).toMatch(/^(<\d+m|\d+(d|mo|y))$/);
        }
      },
    );
  });

  it("applies exact graduation intervals on brand-new Easy and final-step Good/Easy", () => {
    checkProperty(
      { iterations: 500, seed: 1004 },
      (rng) => ({
        nowIso: randomUtcDate(rng, 2024, 2028).toISOString(),
        difficulty: rng.int(0, 10),
        retentionTarget: rng.pick(RETENTION_CHOICES),
      }),
      ({ nowIso, difficulty, retentionTarget }) => {
        const now = new Date(nowIso);
        // Brand-new + Easy always graduates with GRAD_INTERVAL_EASY.
        const fastGrad = nextReview(initialReviewState(now), 5, now, { retentionTarget });
        expect(fastGrad.learningStep).toBeNull();
        expect(fastGrad.fsrsState).toBe("review");
        expect(fastGrad.scheduledDays).toBe(GRAD_INTERVAL_EASY);

        // Final learning step + Good always graduates with GRAD_INTERVAL_GOOD.
        const steps = learningStepsFor(difficulty);
        const atLastStep: ReviewState = {
          ...initialReviewState(now),
          difficulty,
          firstSeen: nowIso.slice(0, 10),
          learningStep: steps.length - 1,
          stepStartedAt: now.getTime() - 60_000,
        };
        const goodGrad = nextReview(atLastStep, 4, now, { retentionTarget });
        expect(goodGrad.learningStep).toBeNull();
        expect(goodGrad.fsrsState).toBe("review");
        expect(goodGrad.scheduledDays).toBe(GRAD_INTERVAL_GOOD);
      },
    );
  });

  it("rejects every invalid runtime grade with RangeError", () => {
    checkProperty(
      { iterations: 500, seed: 1005 },
      (rng) => {
        const mode = rng.int(0, 3);
        let badGrade: number;
        if (mode === 0) badGrade = rng.pick([0, 3, 6, -1, -5, 100] as const);
        else if (mode === 1) badGrade = rng.int(-50, 50) + 0.5;
        else if (mode === 2) badGrade = rng.pick([Number.NaN, Infinity, -Infinity] as const);
        else {
          badGrade = rng.int(-20, 20);
          if (badGrade === 1 || badGrade === 2 || badGrade === 4 || badGrade === 5) badGrade = 3;
        }
        return { badGrade, nowIso: randomUtcDate(rng).toISOString() };
      },
      ({ badGrade, nowIso }) => {
        const now = new Date(nowIso);
        const state = initialReviewState(now);
        expect(() => nextReview(state, badGrade as Grade, now)).toThrow(RangeError);
      },
    );
  });
});
