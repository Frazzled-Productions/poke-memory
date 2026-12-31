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
import { formatDate } from "@/lib/utils/format-date";
import type { SeedPokemon } from "@/lib/pokemon/seed";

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

const { mockLoadSession } = vi.hoisted(() => ({
  mockLoadSession: vi.fn(),
}));

vi.mock("@/lib/review/persistence", () => ({
  loadSession: () => mockLoadSession(),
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
});
