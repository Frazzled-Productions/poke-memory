import { describe, it, expect } from "vitest";
import { pickDistractors } from "@/lib/pokemon/distractors";
import { buildMcOptions, pickMcDistractors } from "@/lib/srs/multipleChoiceDistractors";
import {
  filterPokemon,
  parseFilters,
  type MasteryStatus,
  type PokedexFilters,
  type PokemonCellData,
} from "@/lib/pokemon/filter";
import {
  VALID_SORT_ORDERS,
  compareAlphabetical,
  compareByNational,
  compareClosestToMastery,
  sortPokemon,
} from "@/lib/pokedex/sort";
import {
  BASE_STATS,
  pickPair,
  scoreGuess,
  shufflePair,
} from "@/lib/minigame/higherOrLower";
import { FAVOURITE_SPOT, assignAnchors } from "@/lib/pasture/assign";
import { HABITAT_ZONES } from "@/lib/pasture/zones";
import type { NameReviewCard } from "@/lib/review/session";
import { initialReviewState } from "@/lib/srs/scheduler";
import { Subject } from "@/lib/cards/subjectKey";
import type { SeedPokemon } from "@/lib/pokemon/seed-builder";
import { checkProperty, createRng, type SeededRng } from "@/lib/testing/property";

const TYPES = ["fire", "water", "grass", "electric", "ice", "dragon", "steel", "fairy"] as const;
const CARD_CLASSES = ["locked", "learning", "mastered"] as const;
const MASTERY_STATUSES: readonly MasteryStatus[] = ["all", "new", "learning", "mastered"];

function makePoolEntry(id: number, rng: SeededRng): PokemonCellData {
  const gen = rng.int(1, 9);
  const t1 = rng.pick(TYPES);
  const t2 = rng.bool(0.35) ? rng.pick(TYPES) : t1;
  const types = t1 === t2 ? [t1] : [t1, t2];
  const isDefaultForm = rng.bool(0.8);
  const cardClass = rng.pick(CARD_CLASSES);
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const nameLen = rng.int(4, 10);
  let name = "";
  for (let i = 0; i < nameLen; i++) {
    const ch = letters[rng.int(0, letters.length - 1)];
    name += i === 0 ? ch.toUpperCase() : ch;
  }

  return {
    id,
    speciesId: id <= 1025 ? id : rng.int(1, 1025),
    isDefaultForm,
    formCategory: isDefaultForm ? "default" : "regional",
    formSlug: isDefaultForm ? null : "alola",
    displayName: name,
    name,
    spriteUrl: `/sprites/${id}.png`,
    types,
    stats: {
      hp: rng.int(10, 255),
      attack: rng.int(10, 255),
      defense: rng.int(10, 255),
      specialAttack: rng.int(10, 255),
      specialDefense: rng.int(10, 255),
      speed: rng.int(10, 255),
    },
    flavorText: "",
    flavorTexts: undefined,
    evolutionChain: [],
    height: 10,
    weight: 100,
    baseExperience: 64,
    genus: null,
    generation: `generation-${gen}`,
    captureRate: 45,
    baseHappiness: 50,
    growthRate: null,
    habitat: null,
    genderRate: 4,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    versionGroups: ["red-blue"],
    cardClass,
    masteryProgress:
      cardClass === "locked"
        ? undefined
        : { reps: rng.int(1, 15), scheduledDays: rng.int(1, 60) },
  };
}

function makeUniquePool(rng: SeededRng, minSize: number, maxSize: number): PokemonCellData[] {
  const size = rng.int(minSize, maxSize);
  const ids = new Set<number>();
  while (ids.size < size) {
    ids.add(rng.int(1, 1025));
  }
  return Array.from(ids).map((id) => makePoolEntry(id, rng));
}

describe("lib/pokemon distractors, filter/sort, and minigame invariants", () => {
  it("pickDistractors, pickMcDistractors, and buildMcOptions are deterministic, unique, target-free, and same-gen prioritised", () => {
    checkProperty(
      { iterations: 500, seed: 8001 },
      (rng) => {
        const pool = makeUniquePool(rng, 1, 20);
        const target = rng.pick(pool);
        const count = rng.int(0, 6);
        const seed = `card-${rng.int(1, 10_000)}`;
        return { pool, target, count, seed };
      },
      ({ pool, target, count, seed }) => {
        // Generic pickDistractors.
        const d1 = pickDistractors(target.id, pool, count, seed);
        const d2 = pickDistractors(target.id, pool, count, seed);
        expect(d1).toEqual(d2);
        expect(d1.length).toBe(Math.min(count, pool.length - 1));
        const dIds = new Set(d1.map((p) => p.id));
        expect(dIds.size).toBe(d1.length);
        expect(dIds.has(target.id)).toBe(false);

        // Multiple-choice distractors: default forms only, max 3, same-gen prioritised.
        const mc1 = pickMcDistractors(target.id, target, pool, seed);
        const mc2 = pickMcDistractors(target.id, target, pool, seed);
        expect(mc1).toEqual(mc2);
        const eligibleDefaults = pool.filter((p) => p.isDefaultForm && p.id !== target.id);
        expect(mc1.length).toBe(Math.min(3, eligibleDefaults.length));
        const mcIds = new Set(mc1.map((p) => p.id));
        expect(mcIds.size).toBe(mc1.length);
        expect(mcIds.has(target.id)).toBe(false);
        for (const p of mc1) {
          expect(p.isDefaultForm).toBe(true);
        }
        const sameGenAvailable = eligibleDefaults.filter(
          (p) => p.generation !== null && p.generation === target.generation,
        ).length;
        const sameGenPicked = mc1.filter((p) => p.generation === target.generation).length;
        expect(sameGenPicked).toBe(Math.min(3, sameGenAvailable));

        // buildMcOptions: deterministic, exactly 1 correct option matching target, all distinct IDs.
        const opts1 = buildMcOptions(target.id, target, pool, seed);
        const opts2 = buildMcOptions(target.id, target, pool, seed);
        expect(opts1).toEqual(opts2);
        expect(opts1.length).toBe(mc1.length + 1);
        const correct = opts1.filter((o) => o.isCorrect);
        expect(correct.length).toBe(1);
        expect(correct[0].pokemon.id).toBe(target.id);
        expect(new Set(opts1.map((o) => o.pokemon.id)).size).toBe(opts1.length);
      },
    );
  });

  it("sortPokemon is pure, idempotent, total-ordered, and matches national order under forceAllMastered", () => {
    checkProperty(
      { iterations: 500, seed: 8002 },
      (rng) => ({
        pool: makeUniquePool(rng, 0, 20),
        sort: rng.pick(VALID_SORT_ORDERS),
        forceAllMastered: rng.bool(0.4),
      }),
      ({ pool, sort, forceAllMastered }) => {
        const beforeIds = pool.map((p) => p.id);
        const sorted = sortPokemon(pool, sort, forceAllMastered, "en");
        const sortedTwice = sortPokemon(sorted, sort, forceAllMastered, "en");

        // Does not mutate input; preserves exact set of items; idempotent.
        expect(pool.map((p) => p.id)).toEqual(beforeIds);
        expect(sortedTwice.map((p) => p.id)).toEqual(sorted.map((p) => p.id));
        expect([...sorted.map((p) => p.id)].sort((a, b) => a - b)).toEqual(
          [...beforeIds].sort((a, b) => a - b),
        );

        // Adjacent elements obey the comparator.
        for (let i = 1; i < sorted.length; i++) {
          const prev = sorted[i - 1];
          const curr = sorted[i];
          const cmp =
            sort === "national"
              ? compareByNational(prev, curr)
              : sort === "alphabetical"
                ? compareAlphabetical(prev, curr, "en")
                : compareClosestToMastery(prev, curr, forceAllMastered);
          expect(cmp).toBeLessThanOrEqual(0);
        }

        // Under forceAllMastered, closest-to-mastery collapses to national order.
        if (sort === "closest-to-mastery" && forceAllMastered) {
          const national = sortPokemon(pool, "national", true, "en");
          expect(sorted.map((p) => p.id)).toEqual(national.map((p) => p.id));
        }
      },
    );
  });

  it("filterPokemon is monotone under stricter constraints and parseFilters never throws", () => {
    checkProperty(
      { iterations: 500, seed: 8003 },
      (rng) => {
        const pool = makeUniquePool(rng, 0, 20);
        const baseFilters: PokedexFilters = {
          query: rng.bool(0.3) ? rng.pick(["a", "e", "o", "z"]) : "",
          types: rng.bool(0.4) ? [rng.pick(TYPES)] : [],
          gen: rng.bool(0.3) ? rng.int(1, 9) : null,
          hasAlternateForms: false,
          masteryStatus: rng.pick(MASTERY_STATUSES),
        };
        const extraType = rng.pick(TYPES);
        const extraGen = rng.int(1, 9);
        const queryStr = new URLSearchParams({
          q: baseFilters.query,
          type: rng.pick(["", "fire", "fire, water , ", ",,, "]),
          gen: rng.pick(["", "1", "9", "abc", "-1", "0"]),
          forms: rng.pick(["0", "1", "true", ""]),
          mastery: rng.pick(["all", "new", "learning", "mastered", "bogus", ""]),
        });
        return { pool, baseFilters, extraType, extraGen, queryStr: queryStr.toString() };
      },
      ({ pool, baseFilters, extraType, extraGen, queryStr }) => {
        const base = filterPokemon(pool, baseFilters, "en");
        const baseIdSet = new Set(base.map((p) => p.id));
        const poolIdSet = new Set(pool.map((p) => p.id));

        // Output is always a subset of input.
        for (const p of base) expect(poolIdSet.has(p.id)).toBe(true);

        // Monotonicity: adding a type constraint never grows the result set.
        const stricterType = filterPokemon(
          pool,
          { ...baseFilters, types: [...baseFilters.types, extraType] },
          "en",
        );
        expect(stricterType.length).toBeLessThanOrEqual(base.length);
        for (const p of stricterType) expect(baseIdSet.has(p.id)).toBe(true);

        // Monotonicity: pinning a generation when gen was null never grows the result set.
        if (baseFilters.gen === null) {
          const stricterGen = filterPokemon(pool, { ...baseFilters, gen: extraGen }, "en");
          expect(stricterGen.length).toBeLessThanOrEqual(base.length);
          for (const p of stricterGen) expect(baseIdSet.has(p.id)).toBe(true);
        }

        // parseFilters always produces a valid MasteryStatus and trimmed non-empty type slugs.
        const parsed = parseFilters(new URLSearchParams(queryStr));
        expect(MASTERY_STATUSES).toContain(parsed.masteryStatus);
        for (const t of parsed.types) expect(t.length).toBeGreaterThan(0);
        expect(parsed.gen === null || Number.isInteger(parsed.gen)).toBe(true);
      },
    );
  });

  it("Higher-or-Lower pickPair, shufflePair, and scoreGuess uphold distinctness, determinism, and scoring rules", () => {
    const validStats = new Set(BASE_STATS.map((s) => s.key));

    checkProperty(
      { iterations: 500, seed: 8004 },
      (rng) => {
        const pool: SeedPokemon[] = makeUniquePool(rng, 2, 15);
        const pairSeed = rng.int(1, 100_000);
        const shuffleSeed = rng.int(1, 100_000);
        return { pool, pairSeed, shuffleSeed };
      },
      ({ pool, pairSeed, shuffleSeed }) => {
        const p1 = pickPair(pool, createRng(pairSeed).next);
        const p2 = pickPair(pool, createRng(pairSeed).next);

        // Determinism, distinctness, and valid stat key.
        expect(p1).toEqual(p2);
        expect(p1.left.id).not.toBe(p1.right.id);
        expect(validStats.has(p1.stat)).toBe(true);

        // shufflePair preserves the unordered pair and stat key.
        const shuffled = shufflePair(p1, createRng(shuffleSeed).next);
        expect(shuffled.stat).toBe(p1.stat);
        expect(new Set([shuffled.left.id, shuffled.right.id])).toEqual(
          new Set([p1.left.id, p1.right.id]),
        );

        // Scoring invariant: ties accept both sides; non-ties accept exactly one side.
        const guessLeft = scoreGuess(shuffled.left, shuffled.right, shuffled.stat, "left");
        const guessRight = scoreGuess(shuffled.left, shuffled.right, shuffled.stat, "right");
        const leftVal = shuffled.left.stats[shuffled.stat];
        const rightVal = shuffled.right.stats[shuffled.stat];

        if (leftVal === rightVal) {
          expect(guessLeft).toEqual({ correct: true, tie: true });
          expect(guessRight).toEqual({ correct: true, tie: true });
        } else {
          expect(guessLeft.tie).toBe(false);
          expect(guessRight.tie).toBe(false);
          expect(guessLeft.correct).not.toBe(guessRight.correct);
          expect(guessLeft.correct).toBe(leftVal > rightVal);
        }
      },
    );
  });

  it("assignAnchors is input-order-invariant, assigns every card, and pins favourite without shifting others", () => {
    checkProperty(
      { iterations: 500, seed: 8005 },
      (rng) => {
        const pool = makeUniquePool(rng, 0, 15);
        const zone = rng.pick(HABITAT_ZONES);
        const cards: NameReviewCard[] = pool.map((p) => {
          const base = initialReviewState(new Date("2026-06-01T12:00:00Z"));
          const day = rng.int(1, 28);
          const firstSeen = rng.bool(0.85) ? `2026-05-${String(day).padStart(2, "0")}` : null;
          return {
            ...p,
            cardType: "name",
            subjectKey: Subject.forSpecies(p.id),
            locale: "en",
            state: { ...base, firstSeen },
          };
        });
        const shuffled = [...cards];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = rng.int(0, i);
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        const favId = cards.length > 0 && rng.bool(0.6) ? rng.pick(cards).id : null;
        return { cards, shuffled, zone, favId };
      },
      ({ cards, shuffled, zone, favId }) => {
        const a1 = assignAnchors(cards, zone, favId);
        const a2 = assignAnchors(shuffled, zone, favId);

        // Exact 1:1 count and input-order invariance.
        expect(a1.length).toBe(cards.length);
        expect(a1.map((x) => [x.card.id, x.anchor.x, x.anchor.y, Boolean(x.favourite)])).toEqual(
          a2.map((x) => [x.card.id, x.anchor.x, x.anchor.y, Boolean(x.favourite)]),
        );

        // Favourite gets FAVOURITE_SPOT, and non-favourite cards land in the exact
        // same slots as if the favourite were absent.
        if (favId !== null) {
          const favEntries = a1.filter((x) => x.favourite);
          expect(favEntries.length).toBe(1);
          expect(favEntries[0].card.id).toBe(favId);
          expect(favEntries[0].anchor).toEqual(FAVOURITE_SPOT);

          const withoutFav = assignAnchors(
            cards.filter((c) => c.id !== favId),
            zone,
            null,
          );
          const nonFavFromWith = a1.filter((x) => !x.favourite);
          expect(nonFavFromWith.map((x) => [x.card.id, x.anchor])).toEqual(
            withoutFav.map((x) => [x.card.id, x.anchor]),
          );
        }
      },
    );
  });
});
