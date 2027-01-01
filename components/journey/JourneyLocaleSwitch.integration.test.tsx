/**
 * Real-provider integration tests for Journey language switching (#2339).
 *
 * Uses the REAL `PokemonLocaleProvider`, REAL `DashboardSnapshotProvider`,
 * REAL `CloseToMastery`, REAL `loadSettings`/`saveSettings` over localStorage,
 * and REAL Journey derivations (`deriveCloseToMastery`, `buildCollectionTimeline`,
 * `deriveEvolutionFamilies`, `computeRecords`) so any race between context-driven
 * name updates and delayed local IDB/grade-log reads is reproduced faithfully.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@/components/test-utils/renderWithIntl";
import { PokemonLocaleProvider } from "@/lib/i18n/PokemonLocaleContext";
import { DashboardSnapshotProvider } from "@/components/stats/DashboardSnapshotContext";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings/persistence";
import { KEY_SETTINGS } from "@/lib/storage/keys";
import { initialReviewState } from "@/lib/srs/scheduler";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import type { NameReviewCard, ReverseReviewCard } from "@/lib/review/session";
import { REVERSE_ID_OFFSET } from "@/lib/pokemon/seed";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";
import type { AppLocale } from "@/i18n/locales";

// ---------------------------------------------------------------------------
// Minimal test-environment shims (Next.js router/image, seed, controlled async reads)
// ---------------------------------------------------------------------------

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/journey",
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
  default: ({
    preload: _preload,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { preload?: boolean }) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));

const { mockLoadSession, mockLoadGradeLog, mockSeedPokemon, mockSeedResult } = vi.hoisted(() => {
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
  const CHARMANDER: SeedPokemon = {
    ...BULBASAUR,
    id: 4,
    speciesId: 4,
    displayName: "Charmander",
    name: "Charmander",
    spriteUrl: "/sprites/pokemon/4.png",
    types: ["fire"],
  };
  const seedPokemon = [BULBASAUR, CHARMANDER];
  return {
    mockLoadSession: vi.fn(),
    mockLoadGradeLog: vi.fn(),
    mockSeedPokemon: seedPokemon,
    mockSeedResult: {
      seed: {
        seedPokemon,
        seedEvolutionCards: [],
        seedReverseEvolutionCards: [],
      },
      error: null,
      retry: vi.fn(),
    },
  };
});

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({ user: null, db: null, loading: false }),
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({
    flags: { pretendAllMastered: false },
    anyFlagOn: false,
  }),
}));

vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => mockSeedResult,
}));

vi.mock("@/lib/review/persistence", () => ({
  loadSession: () => mockLoadSession(),
  saveSession: vi.fn().mockResolvedValue({ ok: true }),
  STORAGE_KEY: "poke-memory:review-session:v1",
}));

vi.mock("@/lib/gradelog/persistence", () => ({
  loadGradeLog: () => mockLoadGradeLog(),
}));

vi.mock("@/lib/pokemon/localeNames", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pokemon/localeNames")>();
  const entries = new Map([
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
    loadLocaleNames: () => Promise.resolve(entries),
    getLocaleName: (speciesId: number, locale: "ja" | "zh-Hans" | "zh-Hant") =>
      entries.get(speciesId)?.nameByLocale[locale],
    getLocaleNamesSnapshot: () => entries,
  };
});

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------

import JourneyPage from "@/app/journey/page";

const NOW = new Date("2026-04-14T12:00:00Z");

function makeMasteredNameCard(seed: SeedPokemon, locale: AppLocale): NameReviewCard {
  return {
    ...seed,
    cardType: "name",
    subjectKey: String(seed.id),
    locale,
    state: {
      ...initialReviewState(NOW),
      stability: 30,
      difficulty: 4,
      reps: 5,
      scheduledDays: 30,
      fsrsState: "review",
      firstSeen: "2026-03-01",
      lastReview: "2026-04-14",
    },
  };
}

function makeUnmasteredReverseCard(seed: SeedPokemon, locale: AppLocale): ReverseReviewCard {
  return {
    ...seed,
    id: REVERSE_ID_OFFSET + seed.id,
    pokemonId: seed.id,
    cardType: "reverse",
    subjectKey: String(seed.id),
    locale,
    state: {
      ...initialReviewState(NOW),
      stability: 3,
      difficulty: 5,
      reps: 1,
      scheduledDays: 3,
      fsrsState: "review",
      firstSeen: "2026-04-10",
      lastReview: "2026-04-12",
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function renderJourneyWithRealProviders() {
  return renderWithIntl(
    <PokemonLocaleProvider>
      <DashboardSnapshotProvider>
        <JourneyPage />
      </DashboardSnapshotProvider>
    </PokemonLocaleProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  saveSettings({
    ...DEFAULT_SETTINGS,
    activePokemonNameLocale: "en",
    pokemonNameLocale: "en",
    learningLocales: ["en", "ja", "zh-Hans", "zh-Hant"],
  });
  mockLoadSession.mockReset();
  mockLoadGradeLog.mockReset();
});

afterEach(() => {
  localStorage.clear();
});

describe("JourneyPage real-provider language switch (#2339)", () => {
  it("hides stale English CloseToMastery progress immediately on locale switch while local loadSession and loadGradeLog reads are delayed, never showing Japanese names on stale English entries", async () => {
    // Bulbasaur (#1) is close-to-mastery ONLY in English;
    // Charmander (#4) is close-to-mastery ONLY in Japanese.
    const [bulbasaur, charmander] = mockSeedPokemon;
    const savedSession = {
      cards: [
        makeMasteredNameCard(bulbasaur, "en"),
        makeUnmasteredReverseCard(bulbasaur, "en"),
        makeMasteredNameCard(charmander, "ja"),
        makeUnmasteredReverseCard(charmander, "ja"),
      ],
      limits: {
        name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
        reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        cry: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
      },
    };
    const emptyLog: GradeLogEntry[] = [];

    let sessionGate: ReturnType<typeof deferred<typeof savedSession>> | null = null;
    let logGate: ReturnType<typeof deferred<GradeLogEntry[]>> | null = null;

    mockLoadSession.mockImplementation(() =>
      sessionGate ? sessionGate.promise : Promise.resolve(savedSession),
    );
    mockLoadGradeLog.mockImplementation(() =>
      logGate ? logGate.promise : Promise.resolve(emptyLog),
    );

    renderJourneyWithRealProviders();

    // 1. Initial English render: Bulbasaur appears in CloseToMastery, not Charmander.
    expect((await screen.findAllByText("Bulbasaur")).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("フシギダネ")).toBeNull();
    expect(screen.queryByText("ヒトカゲ")).toBeNull();

    // 2. Delay subsequent local reads, then switch language en -> ja using real
    //    saveSettings (fires SETTINGS_SAVED_EVENT to BOTH real PokemonLocaleProvider and JourneyPage).
    sessionGate = deferred<typeof savedSession>();
    logGate = deferred<GradeLogEntry[]>();
    const logCallsBeforeSwitch = mockLoadGradeLog.mock.calls.length;

    await act(async () => {
      saveSettings({
        ...loadSettings(),
        activePokemonNameLocale: "ja",
        pokemonNameLocale: "ja",
      });
    });

    // While loadSession() is still pending, stale English CloseToMastery MUST be
    // hidden immediately (never rendering Japanese "フシギダネ" on English Bulbasaur!).
    expect(screen.queryAllByText("フシギダネ")).toEqual([]);
    expect(screen.queryAllByText("Bulbasaur")).toEqual([]);
    expect(screen.getByLabelText("Loading journey")).toBeInTheDocument();

    // 3. Resolve loadSession(), keep loadGradeLog() still delayed.
    const pendingSessionGate = sessionGate;
    sessionGate = null;
    await act(async () => {
      pendingSessionGate.resolve(savedSession);
    });
    await waitFor(() => {
      expect(mockLoadGradeLog.mock.calls.length).toBeGreaterThan(logCallsBeforeSwitch);
    });

    // Stale sections must STILL stay hidden while loadGradeLog() is in flight.
    expect(screen.queryAllByText("フシギダネ")).toEqual([]);
    expect(screen.queryAllByText("Bulbasaur")).toEqual([]);
    expect(screen.getByLabelText("Loading journey")).toBeInTheDocument();

    // 4. Resolve loadGradeLog() -> fresh Japanese CloseToMastery (Charmander = ヒトカゲ) renders.
    const pendingLogGate = logGate;
    logGate = null;
    await act(async () => {
      pendingLogGate.resolve(emptyLog);
    });

    expect((await screen.findAllByText("ヒトカゲ")).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Bulbasaur")).toBeNull();
  });

  it("hides stale sections immediately on cross-tab KEY_SETTINGS storage event while local reads are delayed", async () => {
    const [bulbasaur, charmander] = mockSeedPokemon;
    const savedSession = {
      cards: [
        makeMasteredNameCard(bulbasaur, "en"),
        makeUnmasteredReverseCard(bulbasaur, "en"),
        makeMasteredNameCard(charmander, "zh-Hans"),
        makeUnmasteredReverseCard(charmander, "zh-Hans"),
      ],
      limits: {
        name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
        reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        cry: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
      },
    };
    let sessionGate: ReturnType<typeof deferred<typeof savedSession>> | null = null;
    mockLoadSession.mockImplementation(() =>
      sessionGate ? sessionGate.promise : Promise.resolve(savedSession),
    );
    mockLoadGradeLog.mockResolvedValue([]);

    renderJourneyWithRealProviders();
    expect((await screen.findAllByText("Bulbasaur")).length).toBeGreaterThanOrEqual(1);

    // Simulate another tab updating KEY_SETTINGS to zh-Hans and firing storage event.
    sessionGate = deferred<typeof savedSession>();
    localStorage.setItem(
      KEY_SETTINGS,
      JSON.stringify({
        ...loadSettings(),
        activePokemonNameLocale: "zh-Hans",
        pokemonNameLocale: "zh-Hans",
      }),
    );
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY_SETTINGS }));
    });

    // Must never show Simplified Chinese "妙蛙种子" on stale English Bulbasaur progress.
    expect(screen.queryAllByText("妙蛙种子")).toEqual([]);
    expect(screen.queryAllByText("Bulbasaur")).toEqual([]);
    expect(screen.getByLabelText("Loading journey")).toBeInTheDocument();

    const pendingSessionGate = sessionGate;
    sessionGate = null;
    await act(async () => {
      pendingSessionGate.resolve(savedSession);
    });

    expect((await screen.findAllByText("小火龙")).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Bulbasaur")).toBeNull();
  });
});
