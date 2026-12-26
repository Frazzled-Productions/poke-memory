import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@/components/test-utils/renderWithIntl";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import { PICKER_SPRITE_SIZE, PRACTICE_SPRITE_SIZE } from "@/lib/sprites/sizes";
import { KEY_BOOT_SPRITE_HINT } from "@/lib/storage/keys";
import { SEED_POKEMON } from "@/lib/pokemon/seed";

const {
  mockSeedState,
  mockLoadSession,
  mockLoadFlavorTexts,
  mockIsFlavorTextsReady,
  mockDecodeSpriteUrls,
  mockWarmDecodeSprites,
} = vi.hoisted(() => ({
  mockSeedState: {
    current: {
      seed: null as {
        seedPokemon: typeof SEED_POKEMON;
        seedEvolutionCards: [];
        seedReverseEvolutionCards: [];
      } | null,
      error: null as Error | null,
      retry: vi.fn(),
    },
  },
  mockLoadSession: vi.fn(),
  mockLoadFlavorTexts: vi.fn(() => Promise.resolve(new Map())),
  mockIsFlavorTextsReady: vi.fn(() => false),
  mockDecodeSpriteUrls: vi.fn((..._args: unknown[]) => Promise.resolve()),
  mockWarmDecodeSprites: vi.fn((..._args: unknown[]) => undefined),
}));

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));

vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => mockSeedState.current,
}));

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({ user: null, db: null, loading: false }),
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({
    anyFlagOn: false,
    flags: {
      pretendAllMastered: false,
      forceNextStreakMilestone: false,
      forceCardsGraduated: false,
    },
  }),
}));

vi.mock("@/components/favourite/usePartner", () => ({
  usePartner: () => null,
}));

vi.mock("@/lib/review/persistence", async (original) => ({
  ...(await original<typeof import("@/lib/review/persistence")>()),
  loadSession: (...args: unknown[]) => mockLoadSession(...args),
  saveSession: vi.fn(() => Promise.resolve({ ok: true })),
}));

vi.mock("@/lib/gradelog/persistence", async (original) => ({
  ...(await original<typeof import("@/lib/gradelog/persistence")>()),
  loadGradeLog: vi.fn(() => Promise.resolve([])),
}));

vi.mock("@/lib/pokemon/facts", async (original) => ({
  ...(await original<typeof import("@/lib/pokemon/facts")>()),
  loadFlavorTexts: () => mockLoadFlavorTexts(),
  isFlavorTextsReady: () => mockIsFlavorTextsReady(),
}));

vi.mock("@/lib/sprites/decode", async (original) => ({
  ...(await original<typeof import("@/lib/sprites/decode")>()),
  decodeSpriteUrls: (...args: unknown[]) => mockDecodeSpriteUrls(...args),
  warmDecodeSprites: (...args: unknown[]) => mockWarmDecodeSprites(...args),
}));

import { ReviewSession } from "@/components/review/ReviewSession";

const MINI_SEED = SEED_POKEMON.slice(0, 6);

function makeGraduatedNameCards() {
  return MINI_SEED.map((pokemon) => ({
    ...pokemon,
    cardType: "name" as const,
    subjectKey: String(pokemon.id),
    locale: "en" as const,
    state: {
      stability: 30,
      difficulty: 5,
      elapsedDays: 1,
      scheduledDays: 30,
      reps: 4,
      lapses: 0,
      fsrsState: "review" as const,
      dueDate: "2099-01-01",
      lastReview: "2026-01-01",
      firstSeen: "2026-01-01",
      learningStep: null,
      stepStartedAt: null,
      hiddenSince: null,
      seenInPasture: false,
    },
  }));
}

function makeReverseCard(pokemon: (typeof SEED_POKEMON)[number]) {
  return {
    ...pokemon,
    id: 2_000_000 + pokemon.id,
    pokemonId: pokemon.id,
    cardType: "reverse" as const,
    subjectKey: String(pokemon.id),
    locale: "en" as const,
    state: {
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      fsrsState: "new" as const,
      dueDate: "2026-01-01",
      lastReview: null,
      firstSeen: null,
      learningStep: null,
      stepStartedAt: null,
      hiddenSince: null,
      seenInPasture: false,
    },
  };
}

function makeReverseOnlySessionCards() {
  return [
    ...makeGraduatedNameCards(),
    makeReverseCard(MINI_SEED[0]!),
  ];
}

describe("ReviewSession - Option A perf, DPR boot hint, and deferral invariants", () => {
  let origDpr: PropertyDescriptor | undefined;

  beforeEach(() => {
    origDpr = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
    localStorage.clear();
    vi.clearAllMocks();
    mockIsFlavorTextsReady.mockReturnValue(false);
    mockLoadSession.mockResolvedValue(null);
    mockSeedState.current = { seed: null, error: null, retry: vi.fn() };
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origDpr) {
      Object.defineProperty(window, "devicePixelRatio", origDpr);
    } else {
      Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
    }
  });

  it("starts loadSession() in parallel while seed is still null and keeps skeleton geometry stable", () => {
    const { container } = renderWithIntl(<ReviewSession />);

    // IndexedDB session load started immediately on mount before seed arrived.
    expect(mockLoadSession).toHaveBeenCalledTimes(1);
    // Flavour text (1.35 MB) must NOT start on mount while loading.
    expect(mockLoadFlavorTexts).not.toHaveBeenCalled();

    // Loading skeleton reserves square mobile/desktop sprite geometry.
    const busy = container.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
    expect(busy!.innerHTML).toContain("aspect-square h-36 w-36");
  });

  it("defers loadFlavorTexts() until after the first card is ready and idle timer elapses", async () => {
    vi.useFakeTimers();
    mockSeedState.current = {
      seed: {
        seedPokemon: MINI_SEED,
        seedEvolutionCards: [],
        seedReverseEvolutionCards: [],
      },
      error: null,
      retry: vi.fn(),
    };
    mockLoadSession.mockResolvedValue({
      cards: makeReverseOnlySessionCards(),
      limits: DEFAULT_LIMITS,
    });

    renderWithIntl(<ReviewSession />);

    // Flush the async session load microtasks without advancing timers past 4.5s.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole("group", { name: /which pok/i })).toBeInTheDocument();
    expect(mockLoadFlavorTexts).not.toHaveBeenCalled();

    // Advance past the 4.5s idle deferral window.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockLoadFlavorTexts).toHaveBeenCalledTimes(1);
  });

  it("writes 320.webp boot sprite hints for reverse picker tiles on 2x Retina displays (matching next/image 2x currentSrc)", async () => {
    Object.defineProperty(window, "devicePixelRatio", {
      value: 2,
      configurable: true,
    });
    mockSeedState.current = {
      seed: {
        seedPokemon: MINI_SEED,
        seedEvolutionCards: [],
        seedReverseEvolutionCards: [],
      },
      error: null,
      retry: vi.fn(),
    };
    mockLoadSession.mockResolvedValue({
      cards: makeReverseOnlySessionCards(),
      limits: DEFAULT_LIMITS,
    });

    renderWithIntl(<ReviewSession />);

    await waitFor(() => {
      const raw = localStorage.getItem(KEY_BOOT_SPRITE_HINT);
      expect(raw).not.toBeNull();
      const parsed = JSON.parse(raw!) as { urls: string[] };
      expect(parsed.urls.length).toBe(4);
      // On 2x Retina, PICKER_SPRITE_SIZE (150) snaps 150*2 -> PRACTICE_SPRITE_SIZE (320).
      for (const u of parsed.urls) {
        expect(u).toMatch(new RegExp(`/${PRACTICE_SPRITE_SIZE}\\.webp$`));
      }
    });
  });

  it("writes 150.webp boot sprite hints for reverse picker tiles on 1x displays", async () => {
    Object.defineProperty(window, "devicePixelRatio", {
      value: 1,
      configurable: true,
    });
    mockSeedState.current = {
      seed: {
        seedPokemon: MINI_SEED,
        seedEvolutionCards: [],
        seedReverseEvolutionCards: [],
      },
      error: null,
      retry: vi.fn(),
    };
    mockLoadSession.mockResolvedValue({
      cards: makeReverseOnlySessionCards(),
      limits: DEFAULT_LIMITS,
    });

    renderWithIntl(<ReviewSession />);

    await waitFor(() => {
      const raw = localStorage.getItem(KEY_BOOT_SPRITE_HINT);
      expect(raw).not.toBeNull();
      const parsed = JSON.parse(raw!) as { urls: string[] };
      expect(parsed.urls.length).toBe(4);
      for (const u of parsed.urls) {
        expect(u).toMatch(new RegExp(`/${PICKER_SPRITE_SIZE}\\.webp$`));
      }
    });
  });
});
