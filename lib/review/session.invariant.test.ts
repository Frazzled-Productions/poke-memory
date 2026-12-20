import { describe, it, expect } from "vitest";
import {
  buildSession,
  buildSessionQueues,
  countDueTomorrow,
  countNewTomorrow,
  limitBucket,
  stableShuffleForDay,
  type CardTypeKey,
  type DailyLimits,
  type ReviewableCard,
} from "@/lib/review/session";
import {
  MAX_HIDDEN_SHIFT_DAYS,
  reconcileHiddenState,
} from "@/lib/review/filters";
import { EMPTY_SCOPE, type PracticeScope } from "@/lib/review/scope";
import { initialReviewState, type ReviewState } from "@/lib/srs/scheduler";
import type { EvolutionCard, SeedPokemon } from "@/lib/pokemon/seed-builder";
import { EDGE_ID_BASE } from "@/lib/pokemon/seed-constants";
import { addDaysToIsoDate, daysBetweenIsoDates } from "@/lib/utils/dates";
import { checkProperty, type SeededRng } from "@/lib/testing/property";
import type { AppLocale } from "@/i18n/locales";

const LOCALES: readonly AppLocale[] = ["en", "ja", "zh-Hans", "zh-Hant"];
const SAMPLE_TYPES = ["fire", "water", "grass", "electric", "psychic", "dragon"] as const;
const ANCHOR_DAY = "2026-07-10";

function makeSeedPokemon(id: number, rng: SeededRng): SeedPokemon {
  const t1 = rng.pick(SAMPLE_TYPES);
  const t2 = rng.bool(0.35) ? rng.pick(SAMPLE_TYPES) : t1;
  const types = t1 === t2 ? [t1] : [t1, t2];
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Poke${id}`,
    name: `Poke${id}`,
    spriteUrl: `/sprites/${id}.png`,
    types,
    stats: {
      hp: 50,
      attack: 50,
      defense: 50,
      specialAttack: 50,
      specialDefense: 50,
      speed: 50,
    },
    flavorText: "",
    flavorTexts: undefined,
    evolutionChain: [],
    height: 10,
    weight: 100,
    baseExperience: 64,
    genus: null,
    generation: `generation-${((id - 1) % 9) + 1}`,
    captureRate: 45,
    baseHappiness: 50,
    growthRate: null,
    habitat: null,
    genderRate: 4,
    isLegendary: false,
    isMythical: false,
    cryUrl: rng.bool(0.7) ? `/cries/${id}.ogg` : null,
    versionGroups: ["red-blue"],
  };
}

function makeEvolutionCard(edgeIdx: number, preEvoId: number, postEvoId: number): EvolutionCard {
  return {
    cardType: "evolution",
    id: EDGE_ID_BASE + edgeIdx,
    preEvoId,
    preEvoName: `Poke${preEvoId}`,
    preEvoSpriteUrl: `/sprites/${preEvoId}.png`,
    postEvoId,
    postEvoName: `Poke${postEvoId}`,
    postEvoSpriteUrl: `/sprites/${postEvoId}.png`,
    triggerPhrase: "at level 16",
  };
}

function randomCardState(rng: SeededRng, today: string): ReviewState {
  const base = initialReviewState(new Date(`${today}T12:00:00Z`));
  const kind = rng.int(0, 4);
  if (kind === 0) {
    // Brand-new untouched card.
    return base;
  }
  if (kind === 1) {
    // In-step learning card (introduced today or earlier).
    const firstSeen = rng.bool(0.6) ? today : addDaysToIsoDate(today, -rng.int(1, 10));
    return {
      ...base,
      firstSeen,
      learningStep: rng.int(0, 1),
      stepStartedAt: Date.parse(`${today}T10:00:00Z`),
    };
  }
  if (kind === 2) {
    // Graduated card due today or overdue, reviewed before today.
    const lastReview = addDaysToIsoDate(today, -rng.int(1, 20));
    const dueDate = addDaysToIsoDate(today, -rng.int(0, 5));
    return {
      ...base,
      stability: 5 + rng.int(0, 30),
      difficulty: 3 + rng.int(0, 6),
      scheduledDays: rng.int(1, 30),
      reps: rng.int(1, 10),
      lapses: rng.int(0, 2),
      fsrsState: "review",
      firstSeen: addDaysToIsoDate(lastReview, -rng.int(0, 10)),
      lastReview,
      dueDate,
    };
  }
  if (kind === 3) {
    // Already reviewed today (either introduced today or returning review).
    const introducedToday = rng.bool(0.5);
    const firstSeen = introducedToday ? today : addDaysToIsoDate(today, -rng.int(1, 20));
    return {
      ...base,
      stability: 4 + rng.int(0, 25),
      difficulty: 4 + rng.int(0, 4),
      scheduledDays: rng.int(1, 25),
      reps: rng.int(1, 8),
      fsrsState: "review",
      firstSeen,
      lastReview: today,
      dueDate: addDaysToIsoDate(today, rng.int(1, 10)),
    };
  }
  // Graduated card due in the future.
  const lastReview = addDaysToIsoDate(today, -rng.int(1, 10));
  return {
    ...base,
    stability: 10 + rng.int(0, 40),
    difficulty: 4 + rng.int(0, 4),
    scheduledDays: rng.int(2, 40),
    reps: rng.int(2, 12),
    fsrsState: "review",
    firstSeen: addDaysToIsoDate(lastReview, -rng.int(1, 15)),
    lastReview,
    dueDate: addDaysToIsoDate(today, rng.int(1, 15)),
  };
}

function randomLimits(rng: SeededRng): DailyLimits {
  return {
    name: { maxNewPerDay: rng.int(0, 6), maxReviewsPerDay: rng.int(0, 8) },
    evolution: { maxNewPerDay: rng.int(0, 4), maxReviewsPerDay: rng.int(0, 6) },
    reverse: { maxNewPerDay: rng.int(0, 6), maxReviewsPerDay: rng.int(0, 8) },
    cry: { maxNewPerDay: rng.int(0, 5), maxReviewsPerDay: rng.int(0, 6) },
  };
}

describe("lib/review/session and filters invariants", () => {
  it("stableShuffleForDay is deterministic, non-mutating, and always returns an exact permutation", () => {
    checkProperty(
      { iterations: 600, seed: 5001 },
      (rng) => {
        const len = rng.int(0, 40);
        const ids = Array.from({ length: len }, () => rng.int(1, 50_000));
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-365, 365));
        const salt = rng.bool(0.5) ? `user-${rng.int(1, 999)}` : rng.int(0, 10_000);
        return { ids, today, salt };
      },
      ({ ids, today, salt }) => {
        const before = [...ids];
        const a = stableShuffleForDay(ids, today, salt);
        const b = stableShuffleForDay(ids, today, salt);

        expect(ids).toEqual(before);
        expect(a).toEqual(b);
        expect(a.length).toBe(ids.length);
        expect([...a].sort((x, y) => x - y)).toEqual([...ids].sort((x, y) => x - y));
      },
    );
  });

  it("buildSessionQueues enforces daily caps, disjointness, locale isolation, eligibility, and priority ordering", () => {
    checkProperty(
      { iterations: 500, seed: 5002 },
      (rng) => {
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-100, 100));
        const activeLocale = rng.pick(LOCALES);
        const otherLocale = rng.pick(LOCALES.filter((l) => l !== activeLocale));
        const speciesCount = rng.int(3, 14);
        const seed = Array.from({ length: speciesCount }, (_, idx) =>
          makeSeedPokemon(idx + 1, rng),
        );
        const evoSeed: EvolutionCard[] = [];
        for (let i = 1; i < speciesCount; i += 2) {
          evoSeed.push(makeEvolutionCard(i, i, i + 1));
        }

        const now = new Date(`${today}T12:00:00Z`);
        const activeCards = buildSession(seed, evoSeed, now, {
          nameEnabled: true,
          evolutionEnabled: true,
          reverseEnabled: true,
          reverseEvolutionEnabled: rng.bool(0.5),
          cryEnabled: rng.bool(0.6),
          locale: activeLocale,
        }).map((c) => ({ ...c, state: randomCardState(rng, today) }));

        // Add cards in another locale to prove strict locale isolation.
        const foreignCards = buildSession(seed.slice(0, 3), [], now, {
          nameEnabled: true,
          evolutionEnabled: false,
          locale: otherLocale,
        }).map((c) => ({
          ...c,
          id: c.id + 90_000,
          state: randomCardState(rng, today),
        }));

        const cards = [...activeCards, ...foreignCards];
        const limits = randomLimits(rng);

        const useFilter = rng.bool(0.65);
        const eligibleIds = useFilter
          ? activeCards.filter(() => rng.bool(0.6)).map((c) => c.id)
          : null;

        const prioritySpecies = rng.bool(0.6)
          ? Array.from(
              new Set(
                Array.from({ length: rng.int(1, 3) }, () => rng.int(1, speciesCount)),
              ),
            )
          : [];

        const salt = `salt-${rng.int(1, 500)}`;
        return {
          cards,
          activeCards,
          limits,
          today,
          eligibleIds,
          activeLocale,
          prioritySpecies,
          salt,
        };
      },
      ({ cards, activeCards, limits, today, eligibleIds, activeLocale, prioritySpecies, salt }) => {
        const eligibleSet = eligibleIds !== null ? new Set(eligibleIds) : undefined;
        const result = buildSessionQueues(
          cards,
          limits,
          today,
          eligibleSet,
          salt,
          activeLocale,
          prioritySpecies,
        );
        // Determinism.
        const repeat = buildSessionQueues(
          cards,
          limits,
          today,
          eligibleSet,
          salt,
          activeLocale,
          prioritySpecies,
        );
        expect(result).toEqual(repeat);

        // Locale isolation: removing all foreign-locale cards produces identical output.
        const withoutForeign = buildSessionQueues(
          activeCards,
          limits,
          today,
          eligibleSet,
          salt,
          activeLocale,
          prioritySpecies,
        );
        expect(result).toEqual(withoutForeign);

        // Scope filter must NEVER alter daily counters (#333 invariant).
        const unfiltered = buildSessionQueues(
          cards,
          limits,
          today,
          undefined,
          salt,
          activeLocale,
          prioritySpecies,
        );
        expect(result.perType).toEqual(unfiltered.perType);
        expect(result.newIntroducedToday).toBe(unfiltered.newIntroducedToday);
        expect(result.reviewsDoneToday).toBe(unfiltered.reviewsDoneToday);

        // Blended totals equal the sum of per-type counters.
        const buckets: readonly CardTypeKey[] = ["name", "evolution", "reverse", "cry"];
        const sumNew = buckets.reduce((acc, b) => acc + result.perType[b].newIntroducedToday, 0);
        const sumRev = buckets.reduce((acc, b) => acc + result.perType[b].reviewsDoneToday, 0);
        expect(result.newIntroducedToday).toBe(sumNew);
        expect(result.reviewsDoneToday).toBe(sumRev);

        // Uniqueness within each queue and pairwise disjointness across queues.
        const learnSet = new Set(result.learningCardIds);
        const revSet = new Set(result.reviewQueue);
        const newSet = new Set(result.newQueue);
        expect(learnSet.size).toBe(result.learningCardIds.length);
        expect(revSet.size).toBe(result.reviewQueue.length);
        expect(newSet.size).toBe(result.newQueue.length);
        for (const id of revSet) {
          expect(learnSet.has(id)).toBe(false);
          expect(newSet.has(id)).toBe(false);
        }
        for (const id of newSet) {
          expect(learnSet.has(id)).toBe(false);
        }

        // outOfScopeLearningIds is the exact subset of learningCardIds outside eligibleSet.
        const expectedOutOfScope =
          eligibleSet === undefined
            ? []
            : result.learningCardIds.filter((id) => !eligibleSet.has(id));
        expect(result.outOfScopeLearningIds).toEqual(expectedOutOfScope);

        // Per-card validity and per-bucket daily cap enforcement.
        const cardById = new Map<number, ReviewableCard>(cards.map((c) => [c.id, c]));
        const revCounts: Record<CardTypeKey, number> = { name: 0, evolution: 0, reverse: 0, cry: 0 };
        const newCounts: Record<CardTypeKey, number> = { name: 0, evolution: 0, reverse: 0, cry: 0 };

        for (const id of result.learningCardIds) {
          const card = cardById.get(id)!;
          expect(card.locale ?? "en").toBe(activeLocale);
          expect(card.state.learningStep).not.toBeNull();
        }
        for (const id of result.reviewQueue) {
          const card = cardById.get(id)!;
          expect(card.locale ?? "en").toBe(activeLocale);
          expect(card.state.learningStep).toBeNull();
          expect(card.state.lastReview).not.toBeNull();
          expect(card.state.lastReview).not.toBe(today);
          expect(card.state.dueDate <= today).toBe(true);
          if (eligibleSet) expect(eligibleSet.has(id)).toBe(true);
          revCounts[limitBucket(card.cardType)]++;
        }
        for (const id of result.newQueue) {
          const card = cardById.get(id)!;
          expect(card.locale ?? "en").toBe(activeLocale);
          expect(card.state.learningStep).toBeNull();
          expect(card.state.lastReview).toBeNull();
          if (eligibleSet) expect(eligibleSet.has(id)).toBe(true);
          newCounts[limitBucket(card.cardType)]++;
        }

        for (const b of buckets) {
          const maxRevSlots = Math.max(0, limits[b].maxReviewsPerDay - result.perType[b].reviewsDoneToday);
          const maxNewSlots = Math.max(0, limits[b].maxNewPerDay - result.perType[b].newIntroducedToday);
          expect(revCounts[b]).toBeLessThanOrEqual(maxRevSlots);
          expect(newCounts[b]).toBeLessThanOrEqual(maxNewSlots);
        }

        // Priority species cards admitted to newQueue always precede non-priority cards.
        if (prioritySpecies.length > 0) {
          const prioSet = new Set(prioritySpecies);
          let seenNonPriority = false;
          for (const id of result.newQueue) {
            const card = cardById.get(id)!;
            const speciesId =
              card.cardType === "name"
                ? card.id
                : card.cardType === "reverse" || card.cardType === "cry"
                  ? card.pokemonId
                  : card.preEvoId;
            if (prioSet.has(speciesId)) {
              expect(seenNonPriority).toBe(false);
            } else {
              seenNonPriority = true;
            }
          }
        }

        // countDueTomorrow and countNewTomorrow are always bounded non-negative integers.
        const tomorrow = addDaysToIsoDate(today, 1);
        const dueTmrw = countDueTomorrow(cards, tomorrow, eligibleSet, activeLocale);
        const newTmrw = countNewTomorrow(cards, limits, { nameEnabled: true }, eligibleSet, activeLocale);
        expect(dueTmrw).toBeGreaterThanOrEqual(0);
        expect(dueTmrw).toBeLessThanOrEqual(activeCards.length);
        expect(newTmrw).toBeGreaterThanOrEqual(0);
        expect(newTmrw).toBeLessThanOrEqual(limits.name.maxNewPerDay);
      },
    );
  });

  it("reconcileHiddenState is same-day idempotent, never shifts dueDate backwards, and clears stamps on empty scope", () => {
    checkProperty(
      { iterations: 500, seed: 5003 },
      (rng) => {
        const today = addDaysToIsoDate(ANCHOR_DAY, rng.int(-100, 100));
        const now = new Date(`${today}T12:00:00Z`);
        const seed = Array.from({ length: rng.int(2, 10) }, (_, idx) =>
          makeSeedPokemon(idx + 1, rng),
        );
        const cards = buildSession(seed, [], now, {
          nameEnabled: true,
          evolutionEnabled: false,
        }).map((c) => {
          const state = randomCardState(rng, today);
          if (state.firstSeen !== null && state.learningStep === null && rng.bool(0.5)) {
            // Include future-dated stamps (clock skew) and very old stamps (> 365 days).
            state.hiddenSince = addDaysToIsoDate(today, rng.int(-600, 30));
          }
          return { ...c, state };
        });

        const scope: PracticeScope = rng.bool(0.3)
          ? EMPTY_SCOPE
          : {
              gens: rng.bool(0.5) ? [rng.int(1, 9)] : [],
              types: rng.bool(0.5) ? [rng.pick(SAMPLE_TYPES)] : [],
              presets: [],
            };
        return { cards, scope, today };
      },
      ({ cards, scope, today }) => {
        const beforeStates = cards.map((c) => ({ ...c.state }));
        const first = reconcileHiddenState(cards, scope, today);

        for (let i = 0; i < cards.length; i++) {
          const prev = beforeStates[i];
          const curr = cards[i].state;

          // Untouched new cards and in-step learning cards are never modified.
          if (prev.firstSeen === null || prev.learningStep !== null) {
            expect(curr).toEqual(prev);
            continue;
          }

          // Any dueDate shift is strictly within [0, MAX_HIDDEN_SHIFT_DAYS].
          const shift = daysBetweenIsoDates(prev.dueDate, curr.dueDate);
          expect(shift).toBeGreaterThanOrEqual(0);
          expect(shift).toBeLessThanOrEqual(MAX_HIDDEN_SHIFT_DAYS);

          // If un-hidden, the shift equals clamped daysBetween(prev.hiddenSince, today).
          if (prev.hiddenSince !== null && curr.hiddenSince === null) {
            const expectedShift = Math.min(
              Math.max(daysBetweenIsoDates(prev.hiddenSince, today), 0),
              MAX_HIDDEN_SHIFT_DAYS,
            );
            expect(shift).toBe(expectedShift);
          }
        }

        // Same-day idempotence: calling again changes nothing.
        const second = reconcileHiddenState(cards, scope, today);
        expect(second.changed).toBe(false);

        // Clearing the scope always clears every graduated card's hiddenSince stamp.
        reconcileHiddenState(cards, EMPTY_SCOPE, today);
        for (const card of cards) {
          if (card.state.firstSeen !== null && card.state.learningStep === null) {
            expect(card.state.hiddenSince).toBeNull();
          }
        }
        // `changed` accurately reflects whether any card moved in the first pass.
        const anyMoved = cards.some(
          (_, i) =>
            first.session[i].state.hiddenSince !== beforeStates[i].hiddenSince ||
            first.session[i].state.dueDate !== beforeStates[i].dueDate,
        );
        if (!anyMoved && scope === EMPTY_SCOPE) {
          expect(first.changed).toBe(false);
        }
      },
    );
  });
});
