/**
 * Smoke tests for the Pokédex page (#923).
 *
 * Covers line 19 in app/pokedex/page.tsx - the useLocalStorageKey call that
 * was previously uninstrumented and was failing the diff-coverage gate.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithIntl, screen, waitFor } from "@/components/test-utils/renderWithIntl";

// ---------------------------------------------------------------------------
// Mocks - all declared before the component import.
// ---------------------------------------------------------------------------

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/pokedex",
}));

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// ---------------------------------------------------------------------------
// Hoisted fixtures.
// ---------------------------------------------------------------------------

const { mockLoadSession, mockSeedRetry, mockSeedState, STABLE_SEED } = vi.hoisted(() => {
  const STABLE_SEED = {
    seedPokemon: [
      {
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
        flavorTexts: ["A grass Pokémon."],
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
      },
    ] as unknown[],
    seedEvolutionCards: [] as unknown[],
    seedReverseEvolutionCards: [] as unknown[],
  };
  const mockSeedRetry = vi.fn();
  const mockSeedState: { seed: typeof STABLE_SEED | null; error: Error | null; retry: typeof mockSeedRetry } = {
    seed: STABLE_SEED,
    error: null,
    retry: mockSeedRetry,
  };
  return {
    mockLoadSession: vi.fn(),
    mockSeedRetry,
    mockSeedState,
    STABLE_SEED,
  };
});

vi.mock("@/lib/review/persistence", () => ({
  loadSession: mockLoadSession,
  saveSession: vi.fn().mockResolvedValue({ ok: true }),
  bumpSessionStorageKey: vi.fn(),
  STORAGE_KEY: "poke-memory:review-session:v1",
}));

vi.mock("@/lib/hooks/useLocalStorageKey", () => ({
  useLocalStorageKey: vi.fn(() => 0),
}));

vi.mock("@/lib/settings/persistence", () => ({
  loadSettings: vi.fn(() => ({
    masteryRepetitions: 3,
    maxNewPerDay: 10,
    maxReviewsPerDay: 100,
    maxNewEvolutionPerDay: 5,
    maxReviewsEvolutionPerDay: 50,
    reverseCardsEnabled: false,
    maxNewReversePerDay: 10,
    maxReviewsReversePerDay: 100,
    nameCardsEnabled: true,
    evolutionCardsEnabled: true,
    cryCardsEnabled: false,
    reverseEvolutionCardsEnabled: false,
    playCryOnReveal: false,
    practiceScope: { gens: [], types: [], presets: [] },
    earnedBadges: [],
    retentionTarget: 0.9,
  })),
  saveSettings: vi.fn(),
  SETTINGS_SAVED_EVENT: "poke-memory:settings-saved",
}));

vi.mock("@/lib/stats/derive", () => ({
  classifyCard: vi.fn(() => "locked" as const),
  isMastered: vi.fn(() => false),
  MASTERY_REPETITIONS: 3,
}));

vi.mock("@/lib/pokemon/seed", () => ({
  SEED_POKEMON: [
    {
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
      flavorTexts: ["A grass Pokémon."],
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
    },
  ],
  SEED_EVOLUTION_CARDS: [],
  SEED_REVERSE_EVOLUTION_CARDS: [],
  EVOLUTION_ID_OFFSET: 1_000_000,
  REVERSE_ID_OFFSET: 2_000_000,
  REVERSE_EDGE_ID_BASE: 2_500_000,
  CRY_ID_OFFSET: 3_000_000,
}));

vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => mockSeedState,
}));

// Stub heavy child components so the render is fast and focused.
vi.mock("@/components/pokedex/PokedexGrid", () => ({
  default: () => <div data-testid="pokedex-grid" />,
  LoadingSkeleton: () => <div data-testid="loading-skeleton" />,
}));

vi.mock("@/components/pokedex/PokedexFiltered", () => ({
  default: () => <div data-testid="pokedex-filtered" />,
}));

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------

import PokedexPage from "@/app/pokedex/page";
import { useLocalStorageKey } from "@/lib/hooks/useLocalStorageKey";
import { classifyCard } from "@/lib/stats/derive";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  mockLoadSession.mockResolvedValue(null);
  mockSeedState.seed = STABLE_SEED;
  mockSeedState.error = null;
  mockSeedState.retry = mockSeedRetry;
});

describe("PokedexPage", () => {
  it("renders the Pokédex heading and calls useLocalStorageKey", async () => {
    renderWithIntl(<PokedexPage />);

    expect(useLocalStorageKey).toHaveBeenCalledWith("poke-memory:review-session:v1");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /pokédex/i })).toBeInTheDocument();
    });
  });

  it("shows the filtered grid once session data has loaded", async () => {
    mockLoadSession.mockResolvedValue(null);

    renderWithIntl(<PokedexPage />);

    await waitFor(() => {
      expect(screen.getByTestId("pokedex-filtered")).toBeInTheDocument();
    });
  });

  it("shows an accessible error state with retry instead of an endless skeleton when seed fails (#2342)", () => {
    mockSeedState.seed = null;
    mockSeedState.error = new Error("Failed to fetch seed");

    renderWithIntl(<PokedexPage />);

    expect(screen.getByRole("heading", { name: /pokédex/i })).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Could not load game data");
    expect(alert).toHaveTextContent("Check your connection and try again.");
    expect(screen.queryByTestId("loading-skeleton")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mockSeedRetry).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["ja", "ゲームデータを読み込めませんでした", "再試行"],
    ["zh-Hans", "无法加载游戏数据", "重试"],
    ["zh-Hant", "無法載入遊戲資料", "再試一次"],
  ] as const)("renders the seed error state in %s (#2342)", (locale, heading, retryLabel) => {
    mockSeedState.seed = null;
    mockSeedState.error = new Error("network");

    renderWithIntl(<PokedexPage />, { locale });

    expect(screen.getByRole("alert")).toHaveTextContent(heading);
    fireEvent.click(screen.getByRole("button", { name: retryLabel }));
    expect(mockSeedRetry).toHaveBeenCalledTimes(1);
  });

  it("counts a species in its first learning step (firstSeen set, lastReview null) as introduced in the header (#2344)", async () => {
    vi.mocked(classifyCard).mockReturnValue("learning");
    mockLoadSession.mockResolvedValue({
      cards: [
        {
          ...(STABLE_SEED.seedPokemon[0] as Record<string, unknown>),
          cardType: "name",
          subjectKey: "1",
          state: {
            stability: 0.4,
            difficulty: 5,
            elapsedDays: 0,
            scheduledDays: 0,
            reps: 0,
            lapses: 0,
            fsrsState: "learning",
            dueDate: "2026-04-14",
            lastReview: null,
            firstSeen: "2026-04-14",
            learningStep: 0,
            stepStartedAt: Date.now(),
            hiddenSince: null,
            seenInPasture: false,
          },
        },
      ],
      limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    });

    renderWithIntl(<PokedexPage />);

    await waitFor(() => {
      expect(screen.getByText("1 / 1 introduced")).toBeInTheDocument();
    });
  });
});
