import { describe, it, expect } from "vitest";
import { derivePokedexGridProgress, selectLocaleCard } from "@/lib/pokedex/speciesProgress";
import { initialReviewState, nextReview } from "@/lib/srs/scheduler";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import type { NameReviewCard, ReverseReviewCard } from "@/lib/review/session";
import { REVERSE_ID_OFFSET } from "@/lib/pokemon/seed";
import type { AppLocale } from "@/i18n/locales";

const NOW = new Date("2026-04-14T12:00:00Z");

const BULBASAUR: SeedPokemon = {
  id: 1,
  speciesId: 1,
  isDefaultForm: true,
  formCategory: "default",
  formSlug: null,
  displayName: "Bulbasaur",
  name: "Bulbasaur",
  spriteUrl: "/sprites/pokemon/1.png",
  types: ["grass", "poison"],
  stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
  flavorText: "A grass Pokémon.",
  flavorTexts: [],
  evolutionChain: [],
  height: 7,
  weight: 69,
  baseExperience: 64,
  genus: "Seed Pokémon",
  generation: "generation-i",
  captureRate: 45,
  baseHappiness: 50,
  growthRate: "medium-slow",
  habitat: "grassland",
  genderRate: 1,
  isLegendary: false,
  isMythical: false,
  cryUrl: null,
};

const CHARMANDER: SeedPokemon = {
  ...BULBASAUR,
  id: 4,
  speciesId: 4,
  displayName: "Charmander",
  name: "Charmander",
  spriteUrl: "/sprites/pokemon/4.png",
  types: ["fire"],
};

function makeNameCard(
  seed: SeedPokemon,
  locale: AppLocale | undefined,
  stateOverrides: Partial<NameReviewCard["state"]> = {},
): NameReviewCard {
  return {
    ...seed,
    cardType: "name",
    subjectKey: String(seed.id),
    ...(locale !== undefined ? { locale } : {}),
    state: { ...initialReviewState(NOW), ...stateOverrides },
  };
}

describe("selectLocaleCard and derivePokedexGridProgress (#2290/#2344)", () => {
  it.each(["ja", "zh-Hans", "zh-Hant"] as const)(
    "keeps first-Good %s tile as learning and header introduced=1 even when an unseen English row appears after or before it",
    (locale) => {
      const firstGood = nextReview(initialReviewState(NOW), 4, NOW);
      const seenLocaleCard = makeNameCard(BULBASAUR, locale, firstGood);
      const unseenEnCard = makeNameCard(BULBASAUR, "en");

      for (const order of [
        [seenLocaleCard, unseenEnCard],
        [unseenEnCard, seenLocaleCard],
      ]) {
        const { introduced, enrichedPokemon } = derivePokedexGridProgress(
          order,
          [BULBASAUR, CHARMANDER],
          locale,
        );
        expect(introduced).toBe(1);
        expect(enrichedPokemon[0].cardClass).toBe("learning");
        expect(enrichedPokemon[0].masteryProgress).toEqual({
          reps: firstGood.reps,
          scheduledDays: firstGood.scheduledDays,
        });
        expect(enrichedPokemon[1].cardClass).toBe("locked");
        expect(enrichedPokemon[1].masteryProgress).toBeUndefined();

        expect(selectLocaleCard(order, "name", 1, locale)).toBe(seenLocaleCard);
      }
    },
  );

  it("prefers higher progress when duplicate rows exist for the same (id, locale)", () => {
    const locked = makeNameCard(BULBASAUR, "ja");
    const learningLowReps = makeNameCard(BULBASAUR, "ja", {
      firstSeen: "2026-04-14",
      lastReview: "2026-04-14",
      reps: 1,
      scheduledDays: 2,
      stability: 2,
    });
    const learningHighReps = makeNameCard(BULBASAUR, "ja", {
      firstSeen: "2026-04-14",
      lastReview: "2026-04-14",
      reps: 3,
      scheduledDays: 5,
      stability: 5,
    });
    const learningLongerDays = makeNameCard(BULBASAUR, "ja", {
      firstSeen: "2026-04-14",
      lastReview: "2026-04-14",
      reps: 3,
      scheduledDays: 12,
      stability: 12,
    });
    const mastered = makeNameCard(BULBASAUR, "ja", {
      firstSeen: "2026-03-01",
      lastReview: "2026-04-14",
      reps: 5,
      scheduledDays: 25,
      stability: 25,
    });

    // Rank beats locked regardless of order.
    expect(selectLocaleCard([mastered, locked], "name", 1, "ja")).toBe(mastered);
    expect(selectLocaleCard([locked, learningLowReps, learningHighReps, learningLongerDays], "name", 1, "ja")).toBe(
      learningLongerDays,
    );

    const { introduced, enrichedPokemon } = derivePokedexGridProgress(
      [learningLowReps, locked, learningHighReps, learningLongerDays],
      [BULBASAUR],
      "ja",
    );
    expect(introduced).toBe(1);
    expect(enrichedPokemon[0].cardClass).toBe("learning");
    expect(enrichedPokemon[0].masteryProgress).toEqual({ reps: 3, scheduledDays: 12 });
  });

  it("ignores non-name cards, alternate forms not in defaultFormPokemon, and other locales in header tallies", () => {
    const rev: ReverseReviewCard = {
      ...BULBASAUR,
      id: REVERSE_ID_OFFSET + 1,
      pokemonId: 1,
      cardType: "reverse",
      subjectKey: "1",
      locale: "ja",
      state: { ...initialReviewState(NOW), firstSeen: "2026-04-14", lastReview: "2026-04-14", stability: 30 },
    };
    const seenEn = makeNameCard(BULBASAUR, undefined, { firstSeen: "2026-04-14" });
    const seenJa = makeNameCard(BULBASAUR, "ja", { firstSeen: "2026-04-14" });
    const altFormJa = makeNameCard({ ...BULBASAUR, id: 10033, isDefaultForm: false }, "ja", {
      firstSeen: "2026-04-14",
    });

    const jaResult = derivePokedexGridProgress([rev, seenEn, seenJa, altFormJa], [BULBASAUR, CHARMANDER], "ja");
    expect(jaResult.introduced).toBe(1);
    expect(jaResult.enrichedPokemon[0].cardClass).toBe("learning");

    const enResult = derivePokedexGridProgress([rev, seenEn, seenJa], [BULBASAUR, CHARMANDER], "en");
    expect(enResult.introduced).toBe(1);
    expect(enResult.enrichedPokemon[0].cardClass).toBe("learning");

    // A seen card in another locale must NOT leak into an unseen active locale.
    const unseenEn = makeNameCard(BULBASAUR, "en");
    expect(selectLocaleCard([seenJa, unseenEn], "name", 1, "en")).toBe(unseenEn);
    expect(selectLocaleCard([seenJa], "name", 1, "en")).toBeUndefined();
    const enWithOnlyJa = derivePokedexGridProgress([seenJa, unseenEn], [BULBASAUR], "en");
    expect(enWithOnlyJa.introduced).toBe(0);
    expect(enWithOnlyJa.enrichedPokemon[0].cardClass).toBe("locked");

    const nullResult = derivePokedexGridProgress(null, [BULBASAUR], "en");
    expect(nullResult.introduced).toBe(0);
    expect(nullResult.enrichedPokemon[0].cardClass).toBe("locked");
  });
});
