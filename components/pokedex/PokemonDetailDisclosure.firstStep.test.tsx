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

vi.mock("@/lib/i18n/PokemonLocaleContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/i18n/PokemonLocaleContext")>()),
  usePokemonLocaleContext: () => ({
    locale: "en",
    languagesEnabled: false,
    learningLocales: ["en"],
  }),
}));

vi.mock("@/lib/pokemon/facts", () => ({
  getPokemonFacts: () => [],
  isFlavorTextsReady: () => false,
  loadFlavorTexts: () => Promise.resolve(new Map()),
}));

vi.mock("@/lib/timeline/useSpeciesMasteryDate", () => ({
  useSpeciesMasteryDate: () => null,
}));

const { mockLoadSession, mockSaveSession } = vi.hoisted(() => ({
  mockLoadSession: vi.fn(),
  mockSaveSession: vi.fn().mockResolvedValue({ ok: true }),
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
});
