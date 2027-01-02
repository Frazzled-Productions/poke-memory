/**
 * Integration regression tests for #2344:
 *   "Species in a first learning step reads as locked, and the first-reviewed
 *    date never shows"
 *
 * Unlike `PokemonDetailDisclosure.test.tsx`, this file does NOT mock
 * `useCardClass`, `classifyCard`, or `computeSpeciesLegStatuses` - it drives
 * the real hooks and derivations from a real `nextReview(initialReviewState)`
 * state so any disconnect between `firstSeen`, `lastReview`, `useCardClass`,
 * and the journey line is caught directly.
 */

import { screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithIntl } from "@/components/test-utils/renderWithIntl";
import type { AppLocale } from "@/i18n/locales";
import { initialReviewState, nextReview } from "@/lib/srs/scheduler";
import { computeStats } from "@/lib/stats/derive";
import { computePerGameStats } from "@/lib/stats/per-game";
import { formatDate } from "@/lib/utils/format-date";
import type { SeedPokemon } from "@/lib/pokemon/seed";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/pokedex",
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: ({ preload: _preload, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { preload?: boolean }) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));

vi.mock("@/lib/audio/tts", () => ({ speakName: vi.fn() }));
vi.mock("@/lib/audio/cry", () => ({ playCry: vi.fn() }));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({ flags: { pretendAllMastered: false } }),
}));

const { mockPokemonLocale, mockLoadSession, mockSaveSession } = vi.hoisted(() => ({
  mockPokemonLocale: { value: "en" as AppLocale },
  mockLoadSession: vi.fn(),
  mockSaveSession: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/i18n/PokemonLocaleContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/i18n/PokemonLocaleContext")>()),
  usePokemonLocaleContext: () => ({
    locale: mockPokemonLocale.value,
    languagesEnabled: true,
    learningLocales: ["en", "ja", "zh-Hans", "zh-Hant"],
  }),
}));

vi.mock("@/lib/pokemon/localeNames", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pokemon/localeNames")>();
  const mockEntries = new Map([
    [
      1,
      {
        speciesId: 1,
        nameByLocale: { ja: "フシギダネ", "zh-Hans": "妙蛙种子", "zh-Hant": "妙蛙種子" },
        transliterationByLocale: {},
      },
    ],
    [
      4,
      {
        speciesId: 4,
        nameByLocale: { ja: "ヒトカゲ", "zh-Hans": "小火龙", "zh-Hant": "小火龍" },
        transliterationByLocale: {},
      },
    ],
  ]);
  return {
    ...actual,
    loadLocaleNames: () => Promise.resolve(mockEntries),
    getLocaleName: (speciesId: number, locale: "ja" | "zh-Hans" | "zh-Hant") =>
      mockEntries.get(speciesId)?.nameByLocale[locale],
    getLocaleNamesSnapshot: () => mockEntries,
  };
});

vi.mock("@/lib/pokemon/facts", () => ({
  getPokemonFacts: () => [],
  isFlavorTextsReady: () => false,
  loadFlavorTexts: () => Promise.resolve(new Map()),
}));

vi.mock("@/lib/timeline/useSpeciesMasteryDate", () => ({
  useSpeciesMasteryDate: () => null,
}));

vi.mock("@/lib/review/persistence", () => ({
  loadSession: () => mockLoadSession(),
  saveSession: (...args: unknown[]) => mockSaveSession(...args),
  STORAGE_KEY: "poke-memory:review-session:v1",
}));

vi.mock("@/lib/hooks/useLocalStorageKey", () => ({
  useLocalStorageKey: () => 0,
}));

vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => ({
    seed: {
      seedPokemon: [BULBASAUR, CHARMANDER],
      seedEvolutionCards: [],
      seedReverseEvolutionCards: [],
    },
    error: null,
    retry: vi.fn(),
  }),
}));

vi.mock("@/lib/settings/persistence", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/settings/persistence")>();
  return {
    ...actual,
    loadSettings: () => ({
      ...actual.DEFAULT_SETTINGS,
      dateFormat: "dmy" as const,
      timezone: "UTC",
    }),
  };
});

import { PokemonDetailDisclosure } from "./PokemonDetailDisclosure";
import PokedexPage from "@/app/pokedex/page";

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
  flavorText: "A strange seed was planted on its back at birth.",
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
  versionGroups: ["red-blue"],
};

const CHARMANDER: SeedPokemon = {
  ...BULBASAUR,
  id: 4,
  speciesId: 4,
  displayName: "Charmander",
  name: "Charmander",
  spriteUrl: "/sprites/pokemon/4.png",
  types: ["fire"],
  versionGroups: ["red-blue"],
};

const TODAY = "2026-04-14";
const EXPECTED_DATE = formatDate(TODAY, "dmy", "UTC");

beforeEach(() => {
  mockPokemonLocale.value = "en";
  mockLoadSession.mockReset();
});

describe("PokemonDetailDisclosure - first learning step integration (#2344)", () => {
  it("unlocks the detail page and renders the first-reviewed date immediately after a Good grade enters learning step 0", async () => {
    const now = new Date(`${TODAY}T12:00:00Z`);
    const firstStepState = nextReview(initialReviewState(now), 4, now);
    expect(firstStepState.firstSeen).toBe(TODAY);
    expect(firstStepState.lastReview).toBeNull();
    expect(firstStepState.learningStep).toBe(0);

    mockLoadSession.mockResolvedValue({
      cards: [
        {
          ...BULBASAUR,
          cardType: "name" as const,
          subjectKey: "1",
          locale: "en" as const,
          state: firstStepState,
        },
      ],
      limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    });

    renderWithIntl(<PokemonDetailDisclosure pokemon={BULBASAUR} />);

    // Species name is revealed (not locked behind "#001 (locked)").
    expect(await screen.findByRole("heading", { name: "Bulbasaur" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "#001 (locked)" })).toBeNull();

    // Journey line shows the first-reviewed date immediately.
    expect(
      await screen.findByText(`First reviewed ${EXPECTED_DATE}`),
    ).toBeInTheDocument();

    // Per-leg status panel reflects the Name leg as Learning (not Locked / Not started).
    expect(screen.getByText("Learning")).toBeInTheDocument();
  });

  it("keeps a never-graded species locked with no first-reviewed date", async () => {
    const now = new Date(`${TODAY}T12:00:00Z`);
    const unseenState = initialReviewState(now);

    mockLoadSession.mockResolvedValue({
      cards: [
        {
          ...BULBASAUR,
          cardType: "name" as const,
          subjectKey: "1",
          locale: "en" as const,
          state: unseenState,
        },
      ],
      limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    });

    renderWithIntl(<PokemonDetailDisclosure pokemon={BULBASAUR} />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "#001 (locked)" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: "Bulbasaur" })).toBeNull();
    expect(screen.queryByText(/First reviewed/i)).toBeNull();
  });

  it("agrees across Pokédex grid, detail disclosure, and Stats tallies on the exact same first-Good card state (#2344)", async () => {
    const now = new Date(`${TODAY}T12:00:00Z`);
    const firstGoodState = nextReview(initialReviewState(now), 4, now);
    const unseenState = initialReviewState(now);
    expect(firstGoodState.firstSeen).toBe(TODAY);
    expect(firstGoodState.lastReview).toBeNull();
    expect(firstGoodState.learningStep).toBe(0);

    const sessionCards = [
      {
        ...BULBASAUR,
        cardType: "name" as const,
        subjectKey: "1",
        locale: "en" as const,
        state: firstGoodState,
      },
      {
        ...CHARMANDER,
        cardType: "name" as const,
        subjectKey: "4",
        locale: "en" as const,
        state: unseenState,
      },
    ];

    mockLoadSession.mockResolvedValue({
      cards: sessionCards,
      limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    });

    // 1. Pokédex page + real unmocked grid: Bulbasaur is introduced & learning; Charmander is locked.
    const gridView = renderWithIntl(<PokedexPage />);
    expect(await screen.findByText("1 / 2 introduced")).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: "Bulbasaur, learning" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Pokémon #004, locked" }),
    ).toBeInTheDocument();
    gridView.unmount();

    // 2. Detail disclosure on the exact same session cards: unlocked, Learning, First reviewed shown.
    renderWithIntl(<PokemonDetailDisclosure pokemon={BULBASAUR} />);
    expect(await screen.findByRole("heading", { name: "Bulbasaur" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "#001 (locked)" })).toBeNull();
    expect(
      await screen.findByText(`First reviewed ${EXPECTED_DATE}`),
    ).toBeInTheDocument();
    expect(screen.getByText("Learning")).toBeInTheDocument();

    // 3. Stats tallies on the exact same session cards: introduced/learning/locked/gen/type/game all agree.
    const stats = computeStats(sessionCards, TODAY);
    expect(stats.totalCards).toBe(2);
    expect(stats.introduced).toBe(1);
    expect(stats.learning).toBe(1);
    expect(stats.mastered).toBe(0);
    expect(stats.locked).toBe(1);
    expect(stats.perGeneration[0]).toMatchObject({
      gen: 1,
      total: 2,
      introduced: 1,
      mastered: 0,
    });
    expect(stats.perType.find((t) => t.type === "grass")).toMatchObject({
      total: 1,
      introduced: 1,
      mastered: 0,
    });
    expect(stats.perType.find((t) => t.type === "poison")).toMatchObject({
      total: 1,
      introduced: 1,
      mastered: 0,
    });
    expect(stats.perType.find((t) => t.type === "fire")).toMatchObject({
      total: 1,
      introduced: 0,
      mastered: 0,
    });
    expect(stats.dueForecast.every((d) => d.count === 0)).toBe(true);

    const perGame = computePerGameStats(sessionCards, [BULBASAUR, CHARMANDER], false, "en");
    expect(perGame).toEqual([
      { slug: "red-blue", total: 2, introduced: 1, mastered: 0 },
    ]);
  });

  const EXPECTED_BULBASAUR_NAME: Record<AppLocale, string> = {
    en: "Bulbasaur",
    ja: "フシギダネ",
    "zh-Hans": "妙蛙种子",
    "zh-Hant": "妙蛙種子",
  };

  const EXPECTED_CHROME: Record<
    AppLocale,
    {
      introducedOne: string;
      introducedZero: string;
      learningTile: (name: string) => string;
      lockedTile004: string;
      lockedTile001: string;
      legLearning: string;
    }
  > = {
    en: {
      introducedOne: "1 / 2 introduced",
      introducedZero: "0 / 2 introduced",
      learningTile: (name) => `${name}, learning`,
      lockedTile004: "Pokémon #004, locked",
      lockedTile001: "Pokémon #001, locked",
      legLearning: "Learning",
    },
    ja: {
      introducedOne: "1 / 2 表示済み",
      introducedZero: "0 / 2 表示済み",
      learningTile: (name) => `${name}、学習中`,
      lockedTile004: "ポケモン #004、ロック中",
      lockedTile001: "ポケモン #001、ロック中",
      legLearning: "学習中",
    },
    "zh-Hans": {
      introducedOne: "1 / 2 已引入",
      introducedZero: "0 / 2 已引入",
      learningTile: (name) => `${name}，学习中`,
      lockedTile004: "宝可梦 #004，已锁定",
      lockedTile001: "宝可梦 #001，已锁定",
      legLearning: "学习中",
    },
    "zh-Hant": {
      introducedOne: "1 / 2 已引入",
      introducedZero: "0 / 2 已引入",
      learningTile: (name) => `${name}，學習中`,
      lockedTile004: "寶可夢 #004，已鎖定",
      lockedTile001: "寶可夢 #001，已鎖定",
      legLearning: "學習中",
    },
  };

  it.each([
    // Same-axis non-English guest sessions (exact Karasu Chromium repro for ja, zh-Hans, zh-Hant)
    { appLocale: "ja" as AppLocale, pokemonLocale: "ja" as AppLocale },
    { appLocale: "zh-Hans" as AppLocale, pokemonLocale: "zh-Hans" as AppLocale },
    { appLocale: "zh-Hant" as AppLocale, pokemonLocale: "zh-Hant" as AppLocale },
    // Cross-axis combinations covering every appLocale and every pokemonNameLocale (docs/testing.md)
    { appLocale: "en" as AppLocale, pokemonLocale: "ja" as AppLocale },
    { appLocale: "ja" as AppLocale, pokemonLocale: "zh-Hant" as AppLocale },
    { appLocale: "zh-Hans" as AppLocale, pokemonLocale: "en" as AppLocale },
    { appLocale: "zh-Hant" as AppLocale, pokemonLocale: "zh-Hans" as AppLocale },
  ])(
    "does not let an unseen English row overwrite the first-Good tile across grid, header, detail, and Stats (app=$appLocale, names=$pokemonLocale)",
    async ({ appLocale, pokemonLocale }) => {
      mockPokemonLocale.value = pokemonLocale;
      const now = new Date(`${TODAY}T12:00:00Z`);
      const firstGoodState = nextReview(initialReviewState(now), 4, now);
      const unseenState = initialReviewState(now);

      // Include an unseen English row BOTH before (for useCardClass.find order)
      // and omit/include English rows to catch hydrateSession appending unseen en.
      const sessionCards =
        pokemonLocale === "en"
          ? [
              {
                ...BULBASAUR,
                cardType: "name" as const,
                subjectKey: "1",
                locale: "en" as const,
                state: firstGoodState,
              },
              {
                ...CHARMANDER,
                cardType: "name" as const,
                subjectKey: "4",
                locale: "en" as const,
                state: unseenState,
              },
            ]
          : [
              // Unseen English row precedes the seen non-English row AND no English
              // row for Charmander so hydrateSession would append en if locale-unaware.
              {
                ...BULBASAUR,
                cardType: "name" as const,
                subjectKey: "1",
                locale: "en" as const,
                state: unseenState,
              },
              {
                ...BULBASAUR,
                cardType: "name" as const,
                subjectKey: "1",
                locale: pokemonLocale,
                state: firstGoodState,
              },
              {
                ...CHARMANDER,
                cardType: "name" as const,
                subjectKey: "4",
                locale: pokemonLocale,
                state: unseenState,
              },
            ];

      mockLoadSession.mockResolvedValue({
        cards: sessionCards,
        limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
      });

      const chrome = EXPECTED_CHROME[appLocale];
      const expectedName = EXPECTED_BULBASAUR_NAME[pokemonLocale];

      // 1. Pokédex page + real unmocked grid: header count and tile class MUST both agree.
      const gridView = renderWithIntl(<PokedexPage />, { locale: appLocale });
      expect(await screen.findByText(chrome.introducedOne)).toBeInTheDocument();
      expect(
        await screen.findByRole("link", { name: chrome.learningTile(expectedName) }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: chrome.lockedTile001 }),
      ).toBeNull();
      expect(
        screen.getByRole("link", { name: chrome.lockedTile004 }),
      ).toBeInTheDocument();
      gridView.unmount();

      // 2. Detail disclosure: unlocked with localised name + Learning status.
      const detailView = renderWithIntl(<PokemonDetailDisclosure pokemon={BULBASAUR} />, {
        locale: appLocale,
      });
      expect(await screen.findByRole("heading", { name: expectedName })).toBeInTheDocument();
      expect(screen.getByText(chrome.legLearning)).toBeInTheDocument();
      detailView.unmount();

      // 3. Stats & per-game tallies in pokemonLocale agree with grid & header.
      const stats = computeStats(sessionCards, TODAY, 10, false, pokemonLocale);
      expect(stats.introduced).toBe(1);
      expect(stats.learning).toBe(1);
      expect(stats.locked).toBe(1);
      expect(computePerGameStats(sessionCards, [BULBASAUR, CHARMANDER], false, pokemonLocale)).toEqual([
        { slug: "red-blue", total: 2, introduced: 1, mastered: 0 },
      ]);
    },
  );

  it("keeps grid, header, detail, and Stats aligned at 0 introduced when viewing English with only a Japanese first-Good row (#2290/#2344)", async () => {
    mockPokemonLocale.value = "en";
    const now = new Date(`${TODAY}T12:00:00Z`);
    const firstGoodState = nextReview(initialReviewState(now), 4, now);
    const unseenState = initialReviewState(now);

    const sessionCards = [
      {
        ...BULBASAUR,
        cardType: "name" as const,
        subjectKey: "1",
        locale: "ja" as const,
        state: firstGoodState,
      },
      {
        ...BULBASAUR,
        cardType: "name" as const,
        subjectKey: "1",
        locale: "en" as const,
        state: unseenState,
      },
      {
        ...CHARMANDER,
        cardType: "name" as const,
        subjectKey: "4",
        locale: "en" as const,
        state: unseenState,
      },
    ];

    mockLoadSession.mockResolvedValue({
      cards: sessionCards,
      limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    });

    const gridView = renderWithIntl(<PokedexPage />, { locale: "en" });
    expect(await screen.findByText("0 / 2 introduced")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Pokémon #001, locked" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pokémon #004, locked" })).toBeInTheDocument();
    gridView.unmount();

    const stats = computeStats(sessionCards, TODAY, 10, false, "en");
    expect(stats.introduced).toBe(0);
    expect(stats.locked).toBe(2);
  });
});
