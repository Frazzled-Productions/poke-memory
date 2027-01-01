/**
 * Component tests for app/journey/page.tsx - i18n wiring (#1369).
 *
 * Verifies that all user-facing strings flow through useTranslations() and
 * render the correct values in English and Japanese.
 *
 * The page has heavy dependencies on localStorage, the auth context, and animated
 * child components. All of these are mocked so the tests are fast and focused
 * purely on the i18n wiring.
 */

import { act, renderWithIntl, renderJa, screen, waitFor } from "@/components/test-utils/renderWithIntl";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { KEY_SETTINGS } from "@/lib/storage/keys";
import type { AppLocale } from "@/i18n/locales";

// ---------------------------------------------------------------------------
// Module mocks - declared before component imports.
// ---------------------------------------------------------------------------

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// ---------------------------------------------------------------------------
// Hoisted fixtures
// ---------------------------------------------------------------------------

const { mockLoadSession, mockUseAuth, STABLE_SEED } = vi.hoisted(() => ({
  mockLoadSession: vi.fn(),
  mockUseAuth: vi.fn(() => ({ user: null as unknown, db: null as unknown, loading: false })),
  STABLE_SEED: { seedPokemon: [] as unknown[], seedEvolutionCards: [] as unknown[], seedReverseEvolutionCards: [] as unknown[] },
}));

vi.mock("@/lib/review/persistence", () => ({
  loadSession: mockLoadSession,
  saveSession: vi.fn().mockResolvedValue({ ok: true }),
  STORAGE_KEY: "poke-memory:review-session:v1",
}));

vi.mock("@/lib/hooks/useLocalStorageKey", () => ({
  useLocalStorageKey: vi.fn(() => 0),
}));

// The partner has its own tests (TrainerCard, usePartner); here it is absent (#2187).
vi.mock("@/components/favourite/usePartner", () => ({ usePartner: () => null }));

vi.mock("@/lib/settings/persistence", () => ({
  loadSettings: vi.fn(() => ({
    masteryRepetitions: 3,
    maxNewPerDay: 10,
    maxReviewsPerDay: 100,
    maxNewEvolutionPerDay: 5,
    maxReviewsEvolutionPerDay: 50,
    maxNewReversePerDay: 10,
    maxReviewsReversePerDay: 100,
    maxNewCryPerDay: 5,
    maxReviewsCryPerDay: 50,
    evolutionCardsEnabled: true,
    reverseEvolutionCardsEnabled: false,
    cryCardsEnabled: false,
    alternateFormsEnabled: false,
    practiceScope: { gens: [], types: [], presets: [] },
    earnedBadges: [],
    retentionTarget: 0.9,
    timezone: "UTC",
    streakProtection: { spendDates: [] },
    onboarding: {
      practiceSessionsCount: 0,
      guestSignUpNudgeDismissed: false,
    },
  })),
  saveSettings: vi.fn(),
  SETTINGS_SAVED_EVENT: "poke-memory:settings-saved",
}));

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({
    unlocked: false,
    flags: { pretendAllMastered: false },
    setFlag: vi.fn(),
    anyFlagOn: false,
  }),
}));

vi.mock("@/lib/pokemon/seed", () => ({
  SEED_POKEMON: [],
  SEED_EVOLUTION_CARDS: [],
  SEED_REVERSE_EVOLUTION_CARDS: [],
  EVOLUTION_ID_OFFSET: 1_000_000,
  REVERSE_ID_OFFSET: 2_000_000,
  REVERSE_EDGE_ID_BASE: 2_500_000,
  CRY_ID_OFFSET: 3_000_000,
}));

vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => ({
    seed: STABLE_SEED,
    error: null,
    retry: vi.fn(),
  }),
}));

vi.mock("@/lib/review/session", () => ({
  buildSession: vi.fn(() => []),
  hydrateSession: vi.fn(() => ({ cards: [], anyHealed: false })),
  todayString: vi.fn(() => "2026-01-01"),
  DEFAULT_LIMITS: {
    name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
    reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    cry: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
  },
}));

vi.mock("@/lib/review/scope", () => ({
  EMPTY_SCOPE: { gens: [], types: [], presets: [] },
}));

vi.mock("@/lib/gradelog/persistence", () => ({
  loadGradeLog: vi.fn().mockResolvedValue([]),
  GRADE_LOG_APPENDED_EVENT: "poke-memory:grade-log-appended",
}));

vi.mock("@/lib/streak", () => ({
  computeStreak: vi.fn(() => 0),
  effectiveStreakDates: vi.fn((dates: string[]) => dates),
  loadStreakData: vi.fn(() => []),
}));

vi.mock("@/lib/badges/catalog", () => ({
  BADGE_CATALOG: [],
}));

vi.mock("@/lib/badges/check", () => ({
  checkBadges: vi.fn(() => []),
}));

vi.mock("@/lib/badges/derive", () => ({
  masteredSpeciesIds: vi.fn(() => new Set()),
}));

vi.mock("@/lib/sync/cloud", () => ({
  pullSession: vi.fn().mockResolvedValue(null),
  applyCloudAuthoritative: vi.fn(() => []),
}));

vi.mock("@/lib/review/seedOpts", () => ({
  seedOptsFromSettings: vi.fn(() => ({ nameEnabled: true, evolutionEnabled: true, reverseEnabled: false, cryEnabled: false, alternateFormsEnabled: false })),
}));

vi.mock("@/lib/journey/milestones", () => ({
  detectTopMilestone: vi.fn(() => null),
}));

vi.mock("@/lib/journey/closeToMastery", () => ({
  deriveCloseToMastery: vi.fn(() => []),
}));

vi.mock("@/lib/evolution/chains", () => ({
  deriveEvolutionFamilies: vi.fn(() => []),
}));

vi.mock("@/lib/timeline/reconstruct", () => ({
  buildCollectionTimeline: vi.fn((args?: { locale?: AppLocale }) => ({
    events: [],
    masteredCount: 0,
    totalSpecies: 0,
    locale: args?.locale ?? "en",
  })),
}));

vi.mock("@/lib/stats/records", () => ({
  computeRecords: vi.fn(() => null),
}));

vi.mock("@/lib/stats/useCountUp", () => ({
  useCountUp: vi.fn((v: number) => v),
}));

const mockMasterySnapshot = {
  totalCards: 100,
  mastered: 10,
  learning: 20,
  locked: 70,
  introduced: 30,
  perGeneration: [],
  perType: [],
};

vi.mock("@/components/stats/DashboardSnapshotContext", () => ({
  useDashboardSnapshot: vi.fn(() => ({ mastery: mockMasterySnapshot })),
  useProvideDashboardSnapshotInput: vi.fn(),
}));

vi.mock("@/components/stats/TrainerCard", () => ({
  TrainerCard: () => null,
}));

vi.mock("@/components/stats/TypeBreakdown", () => ({
  TypeBreakdown: () => null,
}));

vi.mock("@/components/stats/RecordsCard", () => ({
  RecordsCard: () => null,
}));

vi.mock("@/components/journey/CollectionTimeline", () => ({
  CollectionTimeline: ({ timeline }: { timeline?: { locale?: string } }) => (
    <div data-testid="collection-timeline" data-locale={timeline?.locale ?? ""} />
  ),
}));

vi.mock("@/components/journey/EvolutionWall", () => ({
  EvolutionWall: () => <div data-testid="evolution-wall" />,
}));

vi.mock("@/components/journey/MilestoneShareButton", () => ({
  MilestoneShareButton: () => null,
}));

vi.mock("@/components/journey/CloseToMastery", () => ({
  CloseToMastery: () => <div data-testid="close-to-mastery" />,
}));

vi.mock("@/components/badges/BadgeGallery", () => ({
  BadgeGallery: () => null,
}));

vi.mock("@/components/onboarding/GuestSignUpNudge", () => ({
  GuestSignUpNudge: () => <div data-testid="guest-sign-up-nudge" />,
}));

vi.mock("@/components/onboarding/OnboardingHint", () => ({
  OnboardingHint: () => null,
}));

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------

import JourneyPage from "@/app/journey/page";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(async () => {
  mockLoadSession.mockResolvedValue(null);
  // Reset mockUseAuth to the guest default so tests don't bleed auth state.
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({ user: null, db: null, loading: false });
  // Reset computeStreak to its default (0 = no active streak) so tests don't
  // bleed streak state into each other.
  const { computeStreak } = vi.mocked(await import("@/lib/streak"));
  computeStreak.mockReturnValue(0);
});

describe("JourneyPage - English locale", () => {
  it("renders the current streak heading", async () => {
    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      expect(screen.getByText("Current streak")).toBeInTheDocument();
    });
  });

  it("renders the no-streak empty state when streak is 0", async () => {
    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      expect(
        screen.getByText("No active streak. Review some cards to start one!"),
      ).toBeInTheDocument();
    });
  });

  it("renders the mastery distribution heading", async () => {
    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      expect(screen.getByText("Mastery distribution")).toBeInTheDocument();
    });
  });

  it("renders the Locked ring label", async () => {
    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      expect(screen.getAllByText("Locked").length).toBeGreaterThan(0);
    });
  });

  it("renders the by-generation column headers", async () => {
    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      // journey.byGenerationColumn = "Generation"
      expect(screen.getByText("Generation")).toBeInTheDocument();
      expect(screen.getByText("Mastered / Total")).toBeInTheDocument();
    });
  });
});

describe("JourneyPage - with active streak", () => {
  beforeEach(async () => {
    const { computeStreak } = vi.mocked(
      await import("@/lib/streak"),
    );
    computeStreak.mockReturnValue(5);
  });

  it("renders the daysInARow ICU plural for count=5", async () => {
    renderWithIntl(<JourneyPage />);

    // English: "{count, plural, one {day in a row} other {days in a row}}"
    // Count renders separately as the large animated number; label has no duplication.
    await waitFor(() => {
      expect(screen.getByText("days in a row")).toBeInTheDocument();
    });
  });
});

describe("JourneyPage - Japanese locale", () => {
  it("renders the current streak heading in Japanese", async () => {
    renderJa(<JourneyPage />);

    // ja: journey.currentStreak = "現在の連続日数"
    await waitFor(() => {
      expect(screen.getByText("現在の連続日数")).toBeInTheDocument();
    });
  });

  it("renders the no-streak message in Japanese", async () => {
    renderJa(<JourneyPage />);

    // ja: journey.noStreak = "連続記録なし。カードをレビューして始めましょう！"
    await waitFor(() => {
      expect(
        screen.getByText(/連続記録なし/),
      ).toBeInTheDocument();
    });
  });

  it("renders the mastery distribution heading in Japanese", async () => {
    renderJa(<JourneyPage />);

    // ja: journey.masteryDistribution = "習得状況の分布"
    await waitFor(() => {
      expect(screen.getByText("習得状況の分布")).toBeInTheDocument();
    });
  });

  it("renders the by-generation column headers in Japanese", async () => {
    renderJa(<JourneyPage />);

    await waitFor(() => {
      // ja: journey.byGenerationColumn = "ジェネレーション"
      expect(screen.getByText("ジェネレーション")).toBeInTheDocument();
      // ja: journey.byGenerationMasteredTotal = "習得済み / 合計"
      expect(screen.getByText("習得済み / 合計")).toBeInTheDocument();
    });
  });

  describe("with active streak", () => {
    beforeEach(async () => {
      const { computeStreak } = vi.mocked(await import("@/lib/streak"));
      computeStreak.mockReturnValue(7);
    });

    it("renders the daysInARow ICU plural in Japanese for count=7", async () => {
      renderJa(<JourneyPage />);

      // ja: journey.daysInARow = "{count, plural, other {日連続}}"
      // Count renders separately as the large animated number; label has no duplication.
      await waitFor(() => {
        expect(screen.getByText("日連続")).toBeInTheDocument();
      });
    });
  });
});

// ---------------------------------------------------------------------------
// Super-section structure (#1734 / #1729)
// ---------------------------------------------------------------------------

describe("JourneyPage - super-section headings (#1734)", () => {
  it("renders all three super-section h2 headings in English", async () => {
    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 2, name: "Your progress" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 2, name: "Collection" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 2, name: "Breakdown" }),
      ).toBeInTheDocument();
    });
  });

  it("renders super-section h2 headings in Japanese", async () => {
    renderJa(<JourneyPage />);

    await waitFor(() => {
      // ja: journey.superSectionProgress / superSectionCollection / superSectionBreakdown
      expect(
        screen.getByRole("heading", { level: 2, name: "あなたの進捗" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 2, name: "コレクション" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 2, name: "内訳" }),
      ).toBeInTheDocument();
    });
  });
});

// ---------------------------------------------------------------------------
// GuestSignUpNudge placement (#1731 / #1729)
// ---------------------------------------------------------------------------

describe("JourneyPage - GuestSignUpNudge (#1731)", () => {
  it("renders the nudge for guests (user === null)", async () => {
    renderWithIntl(<JourneyPage />);

    // Default mock: user === null (guest). Nudge should be present.
    await waitFor(() => {
      expect(screen.getByTestId("guest-sign-up-nudge")).toBeInTheDocument();
    });
  });

  it("does not render the nudge for signed-in users", async () => {
    // Override mockUseAuth to simulate a signed-in user for ALL calls in this test.
    mockUseAuth.mockReturnValue({
      user: { id: "u1" },
      db: null,
      loading: false,
    });

    renderWithIntl(<JourneyPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 2, name: "Your progress" }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId("guest-sign-up-nudge")).not.toBeInTheDocument();
  });
});

// #2352: the badge save must build on what is stored at that moment, not on the
// copy read before the awaits, or it puts back whatever changed in between.
describe("JourneyPage - retroactive badge save", () => {
  it("keeps settings saved while the page was loading", async () => {
    const settingsModule = await import("@/lib/settings/persistence");
    const { checkBadges } = await import("@/lib/badges/check");
    const base = settingsModule.loadSettings();
    const before = {
      ...base,
      streakProtection: { balance: 1, spendDates: [] as string[] },
    };
    const during = {
      ...base,
      streakProtection: { balance: 0, spendDates: ["2026-05-30"] },
      earnedBadges: [{ id: "already", earnedAt: "2026-05-01T00:00:00.000Z" }],
    };
    let stored: unknown = before;
    vi.mocked(settingsModule.loadSettings).mockImplementation(() => stored as never);
    vi.mocked(settingsModule.saveSettings).mockClear();
    vi.mocked(settingsModule.saveSettings).mockImplementation((s) => {
      stored = s;
    });
    vi.mocked(checkBadges).mockReturnValue([{ id: "new-badge" }] as never);
    // Another writer (the protection step, a pull) lands during the first await.
    mockLoadSession.mockImplementation(async () => {
      stored = during;
      return null;
    });

    try {
      renderWithIntl(<JourneyPage />);
      await waitFor(() => expect(settingsModule.saveSettings).toHaveBeenCalled());

      expect(stored).toMatchObject({
        streakProtection: { balance: 0, spendDates: ["2026-05-30"] },
        earnedBadges: [{ id: "already" }, { id: "new-badge" }],
      });
    } finally {
      vi.mocked(settingsModule.loadSettings).mockImplementation(() => base);
      vi.mocked(settingsModule.saveSettings).mockReset();
      vi.mocked(checkBadges).mockReset();
      vi.mocked(checkBadges).mockReturnValue([]);
      mockLoadSession.mockReset();
    }
  });
});

// ---------------------------------------------------------------------------
// Live language switching on Journey (#2339)
// ---------------------------------------------------------------------------

describe("JourneyPage - live language switching (#2339)", () => {
  async function setupLocaleTestHarness() {
    const settingsModule = await import("@/lib/settings/persistence");
    const snapshotModule = await import("@/components/stats/DashboardSnapshotContext");
    const timelineModule = await import("@/lib/timeline/reconstruct");
    const ctmModule = await import("@/lib/journey/closeToMastery");
    const badgesDeriveModule = await import("@/lib/badges/derive");
    const recordsModule = await import("@/lib/stats/records");
    const sessionModule = await import("@/lib/review/session");
    const gradeLogModule = await import("@/lib/gradelog/persistence");
    const cloudModule = await import("@/lib/sync/cloud");
    const { checkBadges } = await import("@/lib/badges/check");

    const originalSettings = settingsModule.loadSettings();
    let storedSettings = {
      ...originalSettings,
      pokemonNameLocale: "en" as AppLocale,
      activePokemonNameLocale: "en" as AppLocale,
    };

    const enCard = {
      id: 1,
      speciesId: 1,
      cardType: "name" as const,
      subjectKey: "1",
      locale: "en" as AppLocale,
      state: { stability: 30, reps: 4, lastReview: "2026-01-01" },
    };
    const jaCard = {
      id: 2,
      speciesId: 2,
      cardType: "name" as const,
      subjectKey: "2",
      locale: "ja" as AppLocale,
      state: { stability: 25, reps: 3, lastReview: "2026-01-02" },
    };
    const zhHansCard = {
      id: 3,
      speciesId: 3,
      cardType: "name" as const,
      subjectKey: "3",
      locale: "zh-Hans" as AppLocale,
      state: { stability: 22, reps: 3, lastReview: "2026-01-03" },
    };
    const zhHantCard = {
      id: 4,
      speciesId: 4,
      cardType: "name" as const,
      subjectKey: "4",
      locale: "zh-Hant" as AppLocale,
      state: { stability: 28, reps: 5, lastReview: "2026-01-04" },
    };
    const allCards = [enCard, jaCard, zhHansCard, zhHantCard];

    vi.mocked(settingsModule.loadSettings).mockImplementation(
      () => storedSettings as never,
    );
    vi.mocked(sessionModule.buildSession).mockReturnValue(allCards as never);
    vi.mocked(snapshotModule.useProvideDashboardSnapshotInput).mockClear();
    vi.mocked(timelineModule.buildCollectionTimeline).mockClear();
    vi.mocked(ctmModule.deriveCloseToMastery).mockClear();
    vi.mocked(badgesDeriveModule.masteredSpeciesIds).mockClear();
    vi.mocked(recordsModule.computeRecords).mockClear();
    vi.mocked(gradeLogModule.loadGradeLog).mockReset();
    vi.mocked(gradeLogModule.loadGradeLog).mockResolvedValue([]);
    vi.mocked(cloudModule.pullSession).mockReset();
    vi.mocked(cloudModule.pullSession).mockResolvedValue(null);
    vi.mocked(cloudModule.applyCloudAuthoritative).mockReset();
    vi.mocked(cloudModule.applyCloudAuthoritative).mockReturnValue(allCards as never);
    mockLoadSession.mockClear();
    mockLoadSession.mockResolvedValue(null);

    function setLocale(next: AppLocale) {
      storedSettings = {
        ...storedSettings,
        activePokemonNameLocale: next,
        pokemonNameLocale: next,
      };
    }

    function setStored(patch: Record<string, unknown>) {
      storedSettings = { ...storedSettings, ...patch };
    }

    function getStored() {
      return storedSettings;
    }

    function latestSnapshotLocale(): AppLocale | undefined {
      const calls = vi.mocked(snapshotModule.useProvideDashboardSnapshotInput).mock.calls;
      for (let i = calls.length - 1; i >= 0; i -= 1) {
        const arg = calls[i]?.[0] as { options?: { locale?: AppLocale } } | null;
        if (arg?.options?.locale) return arg.options.locale;
      }
      return undefined;
    }

    function latestTimelineArg() {
      const calls = vi.mocked(timelineModule.buildCollectionTimeline).mock.calls;
      return calls[calls.length - 1]?.[0];
    }

    function latestCloseToMasteryLocale() {
      const calls = vi.mocked(ctmModule.deriveCloseToMastery).mock.calls;
      return calls[calls.length - 1]?.[2];
    }

    function latestMasteredIdsLocale() {
      const calls = vi.mocked(badgesDeriveModule.masteredSpeciesIds).mock.calls;
      return calls[calls.length - 1]?.[2];
    }

    function latestRecordsLocale() {
      const calls = vi.mocked(recordsModule.computeRecords).mock.calls;
      return calls[calls.length - 1]?.[4];
    }

    function cleanup() {
      vi.mocked(settingsModule.loadSettings).mockImplementation(() => originalSettings);
      vi.mocked(settingsModule.saveSettings).mockReset();
      vi.mocked(sessionModule.buildSession).mockReturnValue([]);
      vi.mocked(checkBadges).mockReset();
      vi.mocked(checkBadges).mockReturnValue([]);
      vi.mocked(gradeLogModule.loadGradeLog).mockReset();
      vi.mocked(gradeLogModule.loadGradeLog).mockResolvedValue([]);
      vi.mocked(cloudModule.pullSession).mockReset();
      vi.mocked(cloudModule.pullSession).mockResolvedValue(null);
      vi.mocked(cloudModule.applyCloudAuthoritative).mockReset();
      vi.mocked(cloudModule.applyCloudAuthoritative).mockReturnValue([]);
      mockLoadSession.mockReset();
      mockLoadSession.mockResolvedValue(null);
    }

    async function expectAllSurfacesOnLocale(locale: AppLocale, expectedKey?: string) {
      await waitFor(() => {
        expect(latestTimelineArg()?.locale).toBe(locale);
      });
      expect(latestSnapshotLocale()).toBe(locale);
      expect(latestCloseToMasteryLocale()).toBe(locale);
      expect(latestMasteredIdsLocale()).toBe(locale);
      expect(latestRecordsLocale()).toBe(locale);
      if (expectedKey !== undefined) {
        expect(Array.from(latestTimelineArg()!.currentNameCards.keys())).toEqual([expectedKey]);
      }
    }

    return {
      settingsModule,
      snapshotModule,
      timelineModule,
      ctmModule,
      badgesDeriveModule,
      recordsModule,
      gradeLogModule,
      cloudModule,
      checkBadges,
      setLocale,
      setStored,
      getStored,
      latestSnapshotLocale,
      latestTimelineArg,
      latestCloseToMasteryLocale,
      latestMasteredIdsLocale,
      latestRecordsLocale,
      expectAllSurfacesOnLocale,
      cleanup,
    };
  }

  it("reloads snapshot, timeline, close-to-mastery, next-badge hint and records when SETTINGS_SAVED_EVENT switches language", async () => {
    const h = await setupLocaleTestHarness();
    try {
      renderWithIntl(<JourneyPage />);
      await h.expectAllSurfacesOnLocale("en", "1");

      // Switch language in the status bar while staying on Journey.
      h.setLocale("ja");
      await act(async () => {
        window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
      });
      await h.expectAllSurfacesOnLocale("ja", "2");
    } finally {
      h.cleanup();
    }
  });

  it("updates all 5 surfaces across all supported locales (en -> ja -> zh-Hans -> zh-Hant -> en)", async () => {
    const h = await setupLocaleTestHarness();
    try {
      renderWithIntl(<JourneyPage />);
      await h.expectAllSurfacesOnLocale("en", "1");

      const sequence: Array<{ locale: AppLocale; expectedKey: string }> = [
        { locale: "ja", expectedKey: "2" },
        { locale: "zh-Hans", expectedKey: "3" },
        { locale: "zh-Hant", expectedKey: "4" },
        { locale: "en", expectedKey: "1" },
      ];

      for (const { locale, expectedKey } of sequence) {
        h.setLocale(locale);
        await act(async () => {
          window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
        });
        await h.expectAllSurfacesOnLocale(locale, expectedKey);
      }
    } finally {
      h.cleanup();
    }
  });

  it("reloads on cross-tab KEY_SETTINGS storage event and ignores unrelated storage keys", async () => {
    const h = await setupLocaleTestHarness();
    try {
      renderWithIntl(<JourneyPage />);
      await h.expectAllSurfacesOnLocale("en");
      const timelineCallsBefore = vi.mocked(h.timelineModule.buildCollectionTimeline).mock.calls.length;

      // Unrelated storage key must not trigger a reload.
      await act(async () => {
        window.dispatchEvent(new StorageEvent("storage", { key: "poke-memory:unrelated" }));
      });
      expect(vi.mocked(h.timelineModule.buildCollectionTimeline).mock.calls.length).toBe(timelineCallsBefore);

      // Cross-tab KEY_SETTINGS change updates all surfaces.
      h.setLocale("zh-Hans");
      await act(async () => {
        window.dispatchEvent(new StorageEvent("storage", { key: KEY_SETTINGS }));
      });
      await h.expectAllSurfacesOnLocale("zh-Hans");
    } finally {
      h.cleanup();
    }
  });

  it("does not trigger a redundant full reload for unrelated settings saves (e.g. dismissing a hint)", async () => {
    const h = await setupLocaleTestHarness();
    try {
      renderWithIntl(<JourneyPage />);
      await waitFor(() => {
        expect(h.latestTimelineArg()?.locale).toBe("en");
      });
      const sessionCallsBefore = mockLoadSession.mock.calls.length;
      const timelineCallsBefore = vi.mocked(h.timelineModule.buildCollectionTimeline).mock.calls.length;

      h.setStored({
        onboarding: {
          practiceSessionsCount: 0,
          guestSignUpNudgeDismissed: true,
        },
      });
      await act(async () => {
        window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
      });

      expect(mockLoadSession.mock.calls.length).toBe(sessionCallsBefore);
      expect(vi.mocked(h.timelineModule.buildCollectionTimeline).mock.calls.length).toBe(timelineCallsBefore);
    } finally {
      h.cleanup();
    }
  });

  it("does not self-trigger a duplicate reload when retroactive awardNewBadges saves settings", async () => {
    const h = await setupLocaleTestHarness();
    try {
      vi.mocked(h.checkBadges).mockReturnValueOnce([{ id: "badge-x" }] as never);
      vi.mocked(h.settingsModule.saveSettings).mockImplementation((next) => {
        h.setStored(next as unknown as Record<string, unknown>);
        // Real saveSettings synchronously dispatches SETTINGS_SAVED_EVENT.
        window.dispatchEvent(new CustomEvent(h.settingsModule.SETTINGS_SAVED_EVENT, { detail: next }));
      });

      renderWithIntl(<JourneyPage />);
      await waitFor(() => {
        expect(h.latestTimelineArg()?.locale).toBe("en");
      });

      expect(h.settingsModule.saveSettings).toHaveBeenCalledTimes(1);
      expect(mockLoadSession).toHaveBeenCalledTimes(1);
    } finally {
      h.cleanup();
    }
  });

  it("cancels stale in-flight loads when rapid language switches overlap", async () => {
    const h = await setupLocaleTestHarness();
    try {
      const resolvers: Array<(value: null) => void> = [];
      mockLoadSession.mockImplementation(
        () =>
          new Promise<null>((resolve) => {
            resolvers.push(resolve);
          }),
      );

      renderWithIntl(<JourneyPage />);
      await waitFor(() => {
        expect(resolvers.length).toBe(1);
      });

      // Switch en -> ja before en finishes.
      h.setLocale("ja");
      await act(async () => {
        window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
      });
      await waitFor(() => {
        expect(resolvers.length).toBe(2);
      });

      // Switch ja -> zh-Hant before ja finishes.
      h.setLocale("zh-Hant");
      await act(async () => {
        window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
      });
      await waitFor(() => {
        expect(resolvers.length).toBe(3);
      });

      // Resolve newest load first, then stale loads out of order.
      await act(async () => {
        resolvers[2]!(null);
      });
      await waitFor(() => {
        expect(h.latestTimelineArg()?.locale).toBe("zh-Hant");
      });

      await act(async () => {
        resolvers[0]!(null);
        resolvers[1]!(null);
      });

      // Stale loads must not overwrite the newest locale.
      expect(h.latestTimelineArg()?.locale).toBe("zh-Hant");
      expect(h.latestSnapshotLocale()).toBe("zh-Hant");
      expect(h.latestCloseToMasteryLocale()).toBe("zh-Hant");
      expect(h.latestMasteredIdsLocale()).toBe("zh-Hant");
      expect(h.latestRecordsLocale()).toBe("zh-Hant");
    } finally {
      h.cleanup();
    }
  });

  it("does not commit new locale/cards ahead of a delayed grade-log read after initial load", async () => {
    const h = await setupLocaleTestHarness();
    try {
      renderWithIntl(<JourneyPage />);
      await h.expectAllSurfacesOnLocale("en", "1");
      expect(screen.getByTestId("collection-timeline")).toHaveAttribute("data-locale", "en");

      // Hold the next loadGradeLog() call open so we can inspect the in-flight state.
      let resolveLog!: (value: never[]) => void;
      vi.mocked(h.gradeLogModule.loadGradeLog).mockImplementationOnce(
        () =>
          new Promise<never[]>((resolve) => {
            resolveLog = resolve;
          }),
      );

      h.setLocale("ja");
      await act(async () => {
        window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
      });

      await waitFor(() => {
        expect(h.gradeLogModule.loadGradeLog).toHaveBeenCalledTimes(2);
      });

      // While loadGradeLog is pending, stale en sections MUST be hidden behind
      // the loading skeleton and locale/cards must not commit ahead of the log.
      expect(h.latestSnapshotLocale()).toBe("en");
      expect(h.latestRecordsLocale()).toBe("en");
      expect(screen.queryByTestId("collection-timeline")).not.toBeInTheDocument();
      expect(screen.queryByTestId("close-to-mastery")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Loading journey")).toBeInTheDocument();

      await act(async () => {
        resolveLog([]);
      });
      await h.expectAllSurfacesOnLocale("ja", "2");
      expect(screen.getByTestId("collection-timeline")).toHaveAttribute("data-locale", "ja");
    } finally {
      h.cleanup();
    }
  });

  it("hides stale timeline, evolution wall and close-to-mastery content during a delayed cloud pull after initial load", async () => {
    const h = await setupLocaleTestHarness();
    try {
      localStorage.clear();
      mockUseAuth.mockReturnValue({
        user: { id: "u1" },
        db: { auth: {} },
        loading: false,
      });

      // First pull (initial load on en) resolves immediately; second pull
      // (after en -> ja switch) stays pending so we can inspect the UI mid-pull.
      let resolveSecondPull!: (value: unknown[] | null) => void;
      vi.mocked(h.cloudModule.pullSession)
        .mockResolvedValueOnce([] as never)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSecondPull = resolve as (value: unknown[] | null) => void;
            }) as never,
        );

      renderWithIntl(<JourneyPage />);
      await h.expectAllSurfacesOnLocale("en", "1");
      expect(screen.getByTestId("collection-timeline")).toHaveAttribute("data-locale", "en");
      expect(screen.getByTestId("evolution-wall")).toBeInTheDocument();
      expect(screen.getByTestId("close-to-mastery")).toBeInTheDocument();

      h.setLocale("ja");
      await act(async () => {
        window.dispatchEvent(new Event(h.settingsModule.SETTINGS_SAVED_EVENT));
      });

      await waitFor(() => {
        expect(h.cloudModule.pullSession).toHaveBeenCalledTimes(2);
      });

      // Stale en timeline, evolution wall, and close-to-mastery must NOT remain
      // visible while the delayed ja cloud pull is in flight.
      expect(screen.queryByTestId("collection-timeline")).not.toBeInTheDocument();
      expect(screen.queryByTestId("evolution-wall")).not.toBeInTheDocument();
      expect(screen.queryByTestId("close-to-mastery")).not.toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Collection timeline" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Evolution wall" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Close to mastery" }),
      ).toBeInTheDocument();

      await act(async () => {
        resolveSecondPull([]);
      });
      await h.expectAllSurfacesOnLocale("ja", "2");
      expect(screen.getByTestId("collection-timeline")).toHaveAttribute("data-locale", "ja");
      expect(screen.getByTestId("evolution-wall")).toBeInTheDocument();
      expect(screen.getByTestId("close-to-mastery")).toBeInTheDocument();
    } finally {
      h.cleanup();
    }
  });
});
