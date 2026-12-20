import { describe, it, expect } from "vitest";
import {
  DUE_FORECAST_DAYS,
  MASTERY_STABILITY_DAYS,
  computeStats,
} from "@/lib/stats/derive";
import { filterMastered } from "@/lib/pasture/arrivals";
import { masteredSpeciesIds } from "@/lib/badges/derive";
import { SUPPORTED_LOCALES } from "@/i18n/locales";
import {
  computeAccuracySparkline,
  computeRollingAccuracy,
} from "@/lib/stats/accuracy";
import { computeRecords } from "@/lib/stats/records";
import { addDaysToIsoDate, daysBetweenIsoDates } from "@/lib/utils/dates";
import { initialReviewState, type Grade, type ReviewState } from "@/lib/srs/scheduler";
import type { NameReviewCard, ReverseReviewCard, ReviewableCard } from "@/lib/review/session";
import { REVERSE_ID_OFFSET } from "@/lib/pokemon/seed-constants";
import { Subject } from "@/lib/cards/subjectKey";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";
import { checkProperty, type SeededRng } from "@/lib/testing/property";

const ANCHOR_DAY = "2026-08-15";
const GRADES: readonly Grade[] = [1, 2, 4, 5];
const SAMPLE_TYPES = ["fire", "water", "grass", "electric", "psychic", "dark"] as const;

function makePair(speciesId: number, rng: SeededRng, today: string): [NameReviewCard, ReverseReviewCard] {
  const mkState = (): ReviewState => {
    const base = initialReviewState(new Date(`${today}T12:00:00Z`));
    if (rng.bool(0.3)) return base; // locked
    const stability = rng.bool(0.4)
      ? MASTERY_STABILITY_DAYS + rng.int(0, 40)
      : 1 + rng.int(0, MASTERY_STABILITY_DAYS - 2);
    const firstSeen = addDaysToIsoDate(today, -rng.int(1, 60));
    const lastReview = addDaysToIsoDate(firstSeen, rng.int(0, 30));
    const clampedLast = lastReview > today ? today : lastReview;
    return {
      ...base,
      stability,
      difficulty: 1 + rng.next() * 9,
      scheduledDays: Math.max(1, Math.round(stability)),
      reps: rng.int(1, 10),
      lapses: rng.int(0, 3),
      fsrsState: "review",
      firstSeen,
      lastReview: clampedLast,
      dueDate: addDaysToIsoDate(today, rng.int(-3, 20)),
    };
  };

  const t1 = rng.pick(SAMPLE_TYPES);
  const t2 = rng.bool(0.3) ? rng.pick(SAMPLE_TYPES) : t1;
  const types = t1 === t2 ? [t1] : [t1, t2];

  const baseSeed = {
    speciesId,
    isDefaultForm: true,
    formCategory: "default" as const,
    formSlug: null,
    displayName: `Species${speciesId}`,
    name: `Species${speciesId}`,
    spriteUrl: `/sprites/${speciesId}.png`,
    types,
    stats: { hp: 60, attack: 60, defense: 60, specialAttack: 60, specialDefense: 60, speed: 60 },
    flavorText: "",
    flavorTexts: undefined,
    evolutionChain: [],
    height: 10,
    weight: 100,
    baseExperience: 64,
    genus: null,
    generation: "generation-i",
    captureRate: 45,
    baseHappiness: 50,
    growthRate: null,
    habitat: null,
    genderRate: 4,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    versionGroups: ["red-blue"],
  };

  const nameCard: NameReviewCard = {
    ...baseSeed,
    id: speciesId,
    cardType: "name",
    subjectKey: Subject.forSpecies(speciesId),
    locale: "en",
    state: mkState(),
  };

  const reverseCard: ReverseReviewCard = {
    ...baseSeed,
    id: REVERSE_ID_OFFSET + speciesId,
    pokemonId: speciesId,
    cardType: "reverse",
    subjectKey: Subject.forSpecies(speciesId),
    locale: "en",
    state: mkState(),
  };

  return [nameCard, reverseCard];
}

describe("lib/stats and lib/utils/dates invariants", () => {
  it("addDaysToIsoDate and daysBetweenIsoDates satisfy round-trip, antisymmetry, and additivity", () => {
    checkProperty(
      { iterations: 600, seed: 6001 },
      (rng) => ({
        base: addDaysToIsoDate("2020-01-01", rng.int(0, 4000)),
        k1: rng.int(-1500, 1500),
        k2: rng.int(-1500, 1500),
      }),
      ({ base, k1, k2 }) => {
        const shifted = addDaysToIsoDate(base, k1);
        const shifted2 = addDaysToIsoDate(shifted, k2);

        // Round-trip.
        expect(addDaysToIsoDate(shifted, -k1)).toBe(base);
        expect(daysBetweenIsoDates(base, shifted)).toBe(k1);

        // Antisymmetry.
        expect(daysBetweenIsoDates(shifted, base)).toBe(-k1);

        // Additivity (group action).
        expect(daysBetweenIsoDates(base, shifted2)).toBe(k1 + k2);
        expect(
          daysBetweenIsoDates(base, shifted) + daysBetweenIsoDates(shifted, shifted2),
        ).toBe(daysBetweenIsoDates(base, shifted2));
      },
    );
  });

  it("computeStats preserves exact card partitions, generation sums, forecast dates, struggling order, and forceAllMastered", () => {
    checkProperty(
      { iterations: 500, seed: 6002 },
      (rng) => {
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-120, 120));
        const count = rng.int(0, 18);
        const cards: ReviewableCard[] = [];
        const usedIds = new Set<number>();
        while (usedIds.size < count) {
          usedIds.add(rng.int(1, 1025));
        }
        for (const id of usedIds) {
          const [nameCard, reverseCard] = makePair(id, rng, today);
          cards.push(nameCard);
          if (rng.bool(0.85)) cards.push(reverseCard);
        }
        const strugglingLimit = rng.int(0, 10);
        return { cards, today, strugglingLimit, nameCount: usedIds.size };
      },
      ({ cards, today, strugglingLimit, nameCount }) => {
        const stats = computeStats(cards, today, strugglingLimit, false, "en");

        // Exact partition invariants.
        expect(stats.totalCards).toBe(nameCount);
        expect(stats.introduced + stats.locked).toBe(stats.totalCards);
        expect(stats.learning + stats.mastered).toBe(stats.introduced);
        expect(stats.introduced).toBeGreaterThanOrEqual(0);
        expect(stats.locked).toBeGreaterThanOrEqual(0);
        expect(stats.learning).toBeGreaterThanOrEqual(0);
        expect(stats.mastered).toBeGreaterThanOrEqual(0);

        // Generation rollup equals top-level counts (all IDs are in 1..1025).
        expect(stats.perGeneration.length).toBe(9);
        const genTotal = stats.perGeneration.reduce((s, g) => s + g.total, 0);
        const genIntro = stats.perGeneration.reduce((s, g) => s + g.introduced, 0);
        const genMastered = stats.perGeneration.reduce((s, g) => s + g.mastered, 0);
        expect(genTotal).toBe(stats.totalCards);
        expect(genIntro).toBe(stats.introduced);
        expect(genMastered).toBe(stats.mastered);

        // Due forecast length, consecutive dates, and non-negative counts.
        expect(stats.dueForecast.length).toBe(DUE_FORECAST_DAYS);
        for (let i = 0; i < DUE_FORECAST_DAYS; i++) {
          expect(stats.dueForecast[i].date).toBe(addDaysToIsoDate(today, i));
          expect(stats.dueForecast[i].count).toBeGreaterThanOrEqual(0);
        }

        // Struggling list cap and ascending easeFactor order (inverse of descending FSRS difficulty).
        expect(stats.struggling.length).toBeLessThanOrEqual(strugglingLimit);
        for (let i = 0; i < stats.struggling.length; i++) {
          const curr = stats.struggling[i];
          expect(curr.easeFactor).toBeGreaterThanOrEqual(1.3);
          expect(curr.easeFactor).toBeLessThanOrEqual(2.5);
          if (i > 0) {
            expect(stats.struggling[i - 1].easeFactor).toBeLessThanOrEqual(curr.easeFactor);
          }
        }

        // Cross-module single-source-of-truth parity: computeStats, filterMastered, and
        // masteredSpeciesIds agree identically for every locale and forceAllMastered axis.
        const pastureMastered = filterMastered(cards, false, "en");
        const badgeMastered = masteredSpeciesIds(cards, false, "en");
        expect(pastureMastered.length).toBe(stats.mastered);
        expect(badgeMastered.size).toBe(stats.mastered);
        expect(new Set(pastureMastered.map((c) => c.id))).toEqual(badgeMastered);

        // Superuser forceAllMastered axis: every card is mastered, 0 locked, 0 learning.
        const forced = computeStats(cards, today, strugglingLimit, true, "en");
        expect(forced.totalCards).toBe(nameCount);
        expect(forced.mastered).toBe(nameCount);
        expect(forced.introduced).toBe(nameCount);
        expect(forced.learning).toBe(0);
        expect(forced.locked).toBe(0);
        expect(filterMastered(cards, true, "en").length).toBe(nameCount);
        expect(masteredSpeciesIds(cards, true, "en").size).toBe(nameCount);

        // Other locales have 0 mastered cards when all cards belong to "en".
        for (const loc of SUPPORTED_LOCALES) {
          if (loc === "en") continue;
          expect(computeStats(cards, today, strugglingLimit, false, loc).mastered).toBe(0);
          expect(filterMastered(cards, false, loc).length).toBe(0);
          expect(masteredSpeciesIds(cards, false, loc).size).toBe(0);
        }
      },
    );
  });

  it("computeAccuracySparkline agrees exactly with computeRollingAccuracy over the same window", () => {
    checkProperty(
      { iterations: 500, seed: 6003 },
      (rng) => {
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-150, 150));
        const windowDays = rng.int(1, 45);
        const entryCount = rng.int(0, 50);
        const log: GradeLogEntry[] = Array.from({ length: entryCount }, (_, idx) => {
          const date = addDaysToIsoDate(today, rng.int(-60, 5));
          return {
            date,
            grade: rng.pick(GRADES),
            cardType: "name",
            occurredAt: Date.parse(`${date}T12:00:00Z`) + idx,
            locale: "en",
          };
        });
        return { log, today, windowDays };
      },
      ({ log, today, windowDays }) => {
        const spark = computeAccuracySparkline(log, today, windowDays);
        const rolling = computeRollingAccuracy(log, today, windowDays);

        expect(spark.length).toBe(windowDays);
        expect(spark[spark.length - 1].date).toBe(today);

        let sumPasses = 0;
        let sumTotal = 0;
        for (let i = 0; i < spark.length; i++) {
          const pt = spark[i];
          if (i > 0) {
            expect(daysBetweenIsoDates(spark[i - 1].date, pt.date)).toBe(1);
          }
          expect(pt.passes).toBeGreaterThanOrEqual(0);
          expect(pt.passes).toBeLessThanOrEqual(pt.total);
          if (pt.total === 0) {
            expect(pt.accuracy).toBeNull();
          } else {
            expect(pt.accuracy).toBe(pt.passes / pt.total);
            expect(pt.accuracy!).toBeGreaterThanOrEqual(0);
            expect(pt.accuracy!).toBeLessThanOrEqual(1);
          }
          sumPasses += pt.passes;
          sumTotal += pt.total;
        }

        // Exact cross-function consistency between sparkline aggregate and rolling accuracy.
        if (sumTotal === 0) {
          expect(rolling).toBeNull();
        } else {
          expect(rolling).toBe(sumPasses / sumTotal);
        }
      },
    );
  });

  it("computeRecords returns finite non-negative bounds and honours forceAllMastered", () => {
    checkProperty(
      { iterations: 500, seed: 6004 },
      (rng) => {
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-100, 100));
        const speciesCount = rng.int(0, 12);
        const cards: ReviewableCard[] = [];
        for (let i = 1; i <= speciesCount; i++) {
          const [n, r] = makePair(i, rng, today);
          cards.push(n, r);
        }
        const log: GradeLogEntry[] = Array.from({ length: rng.int(0, 30) }, (_, idx) => {
          const date = addDaysToIsoDate(today, rng.int(-30, 0));
          return {
            date,
            grade: rng.pick(GRADES),
            cardType: "name",
            occurredAt: Date.parse(`${date}T12:00:00Z`) + idx,
          };
        });
        const streakDates = Array.from({ length: rng.int(0, 20) }, () =>
          addDaysToIsoDate(today, rng.int(-30, 0)),
        );
        return { cards, log, streakDates, speciesCount };
      },
      ({ cards, log, streakDates, speciesCount }) => {
        const rec = computeRecords(cards, log, streakDates, false, "en");
        expect(rec.longestStreak).toBeGreaterThanOrEqual(0);
        expect(rec.longestStreak).toBeLessThanOrEqual(new Set(streakDates).size);
        expect(rec.bestReviewDay).toBeGreaterThanOrEqual(0);
        expect(rec.bestReviewDay).toBeLessThanOrEqual(log.length);

        if (rec.avgDaysToMastery !== null) {
          expect(Number.isFinite(rec.avgDaysToMastery)).toBe(true);
          expect(rec.avgDaysToMastery).toBeGreaterThanOrEqual(0);
        }
        if (rec.mostMasteredIn7d !== null) {
          expect(rec.mostMasteredIn7d).toBeGreaterThanOrEqual(1);
          expect(rec.mostMasteredIn7d).toBeLessThanOrEqual(speciesCount);
        }

        const forced = computeRecords(cards, log, streakDates, true, "en");
        expect(forced.longestStreak).toBe(rec.longestStreak);
        expect(forced.bestReviewDay).toBe(rec.bestReviewDay);
        if (speciesCount > 0) {
          expect(forced.avgDaysToMastery).toBe(0);
          expect(forced.mostMasteredIn7d).toBe(speciesCount);
        }
      },
    );
  });
});
