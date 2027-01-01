/**
 * End-to-end recovery tests for SeedLoadError + real SeedProvider + real
 * loadSeed() (#2342).
 *
 * Unlike the mocked-useSeed page unit tests, this suite mounts the real
 * <SeedProvider> backed by the real async `loadSeed()` fetch loader so
 * clicking Retry in `components/ui/SeedLoadError.tsx` drives an actual
 * failure -> retry -> live populated view transition on Pokédex and Pasture.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { renderWithIntl, screen, waitFor } from "@/components/test-utils/renderWithIntl";
import { SeedProvider } from "@/lib/pokemon/SeedContext";
import { _resetSeedAsyncCache } from "@/lib/pokemon/seed-async";
import PokedexPage from "@/app/pokedex/page";
import PasturePage from "@/app/pasture/page";

// ---------------------------------------------------------------------------
// Minimal environment stubs (SeedProvider, loadSeed, SeedLoadError, and the
// pages themselves are all REAL).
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

const { mockLoadSession } = vi.hoisted(() => ({
  mockLoadSession: vi.fn(),
}));

vi.mock("@/lib/review/persistence", () => ({
  loadSession: mockLoadSession,
  saveSession: vi.fn().mockResolvedValue({ ok: true }),
  STORAGE_KEY: "poke-memory:review-session:v1",
}));

vi.mock("@/lib/hooks/useLocalStorageKey", () => ({
  useLocalStorageKey: vi.fn(() => 0),
}));

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({ user: null, db: null, loading: false }),
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({
    unlocked: false,
    flags: { pretendAllMastered: false },
    setFlag: vi.fn(),
    anyFlagOn: false,
  }),
}));

vi.mock("@/components/pokedex/PokedexFiltered", () => ({
  default: ({ enrichedPokemon }: { enrichedPokemon: Array<{ name: string }> }) => (
    <div data-testid="pokedex-filtered">
      {enrichedPokemon.map((p) => p.name).join(",")}
    </div>
  ),
}));

vi.mock("@/components/pasture/useIdleBehaviour", () => ({
  useIdleBehaviour: () => undefined,
}));

vi.mock("@/components/pasture/PastureZone", () => ({
  PastureZone: ({ label, placements }: { label: string; placements: unknown[] }) => (
    <div data-testid="pasture-zone" data-count={placements.length}>
      {label}
    </div>
  ),
}));

// ---------------------------------------------------------------------------
// Realistic core + chains payloads matching public/pokemon-data/*.json
// ---------------------------------------------------------------------------

const CORE_JSON = [
  {
    id: 1,
    speciesId: 1,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: "Bulbasaur",
    name: "Bulbasaur",
    height: 7,
    weight: 69,
    baseExperience: 64,
    types: ["grass", "poison"],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "A strange seed was planted on its back at birth.",
    genus: "Seed Pokémon",
    generation: "generation-i",
    captureRate: 45,
    baseHappiness: 70,
    growthRate: "medium-slow",
    habitat: "grassland",
    genderRate: 1,
    isLegendary: false,
    isMythical: false,
    spriteUrl: "/sprites/pokemon/1.png",
    cryUrl: null,
    versionGroups: ["red-blue"],
  },
  {
    id: 25,
    speciesId: 25,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: "Pikachu",
    name: "Pikachu",
    height: 4,
    weight: 60,
    baseExperience: 112,
    types: ["electric"],
    stats: { hp: 35, attack: 55, defense: 40, specialAttack: 50, specialDefense: 50, speed: 90 },
    flavorText: "Keeps its tail raised to monitor its surroundings.",
    genus: "Mouse Pokémon",
    generation: "generation-i",
    captureRate: 190,
    baseHappiness: 70,
    growthRate: "medium",
    habitat: "forest",
    genderRate: 4,
    isLegendary: false,
    isMythical: false,
    spriteUrl: "/sprites/pokemon/25.png",
    cryUrl: null,
    versionGroups: ["red-blue"],
  },
];

const CHAINS_JSON = { chains: {}, pokemonChain: {} };

function installFailOnceThenSucceedFetch() {
  let coreAttempts = 0;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("generated-core.json")) {
      coreAttempts += 1;
      if (coreAttempts === 1) {
        return new Response("Service Unavailable", { status: 503 });
      }
      return new Response(JSON.stringify(CORE_JSON), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("generated-chains.json")) {
      return new Response(JSON.stringify(CHAINS_JSON), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("Not Found", { status: 404 });
  });
}

describe("SeedLoadError end-to-end retry recovery through SeedProvider (#2342)", () => {
  beforeEach(() => {
    _resetSeedAsyncCache();
    localStorage.clear();
    mockLoadSession.mockReset();
    mockLoadSession.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    _resetSeedAsyncCache();
  });

  it("recovers Pokédex from HTTP 503 seed failure into the populated grid on Retry click", async () => {
    installFailOnceThenSucceedFetch();
    const user = userEvent.setup();

    renderWithIntl(
      <SeedProvider>
        <PokedexPage />
      </SeedProvider>,
    );

    // 1. Initial seed fetch fails -> accessible SeedLoadError renders.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load game data");
    const retryBtn = screen.getByRole("button", { name: "Try again" });

    // 2. Click Retry -> SeedProvider retries loadSeed() and recovers.
    await user.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByTestId("pokedex-filtered")).toHaveTextContent("Bulbasaur,Pikachu");
    });
    expect(screen.getByText("0 / 2 introduced")).toBeInTheDocument();
  });

  it("recovers Pasture from seed failure into populated habitat zones on Retry click", async () => {
    installFailOnceThenSucceedFetch();
    const masteredState = {
      stability: 30,
      difficulty: 5,
      elapsedDays: 30,
      scheduledDays: 30,
      reps: 4,
      lapses: 0,
      fsrsState: "review" as const,
      dueDate: "2099-01-01",
      lastReview: "2026-05-01",
      firstSeen: "2026-04-01",
      learningStep: null,
      stepStartedAt: null,
      hiddenSince: null,
      seenInPasture: true,
    };
    mockLoadSession.mockResolvedValue({
      cards: [
        {
          ...CORE_JSON[1],
          cardType: "name",
          subjectKey: "25",
          locale: "en",
          state: masteredState,
        },
        {
          ...CORE_JSON[1],
          id: 2_000_025,
          pokemonId: 25,
          cardType: "reverse",
          subjectKey: "25",
          locale: "en",
          state: masteredState,
        },
      ],
      limits: {
        name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
        reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        cry: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
      },
    });
    const user = userEvent.setup();

    renderWithIntl(
      <SeedProvider>
        <PasturePage />
      </SeedProvider>,
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load game data");

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByTestId("pasture-zone")).toHaveAttribute("data-count", "1");
    });
  });

  it("recovers Pokédex in Japanese locale when clicking the localised retry button", async () => {
    installFailOnceThenSucceedFetch();
    const user = userEvent.setup();

    renderWithIntl(
      <SeedProvider>
        <PokedexPage />
      </SeedProvider>,
      { locale: "ja" },
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("ゲームデータを読み込めませんでした");

    await user.click(screen.getByRole("button", { name: "再試行" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByTestId("pokedex-filtered")).toHaveTextContent("Bulbasaur,Pikachu");
    });
  });
});
