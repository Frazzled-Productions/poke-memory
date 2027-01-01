import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { isBackupFile, BACKUP_VERSION } from "./schema";
import { buildBackupPayload, exportProgress, validateBackup, applyBackup } from "./io";
import { SEED_POKEMON, SEED_EVOLUTION_CARDS } from "@/lib/pokemon/seed";
import type { BackupFile } from "./schema";
import { buildSession, type DailyLimits } from "@/lib/review/session";
import type { UserSettings } from "@/lib/settings/persistence";
import { DEFAULT_LABS_FLAGS } from "@/lib/labs/flags";

vi.mock("@/lib/review/persistence", async (original) => ({
  ...(await original<typeof import("@/lib/review/persistence")>()),
  loadSession: vi.fn(),
  readSessionForExport: vi.fn(),
  replaceSession: vi.fn(),
}));
vi.mock("@/lib/settings/persistence", async (original) => ({
  ...(await original<typeof import("@/lib/settings/persistence")>()),
  loadSettings: vi.fn(),
  saveSettings: vi.fn(),
  DEFAULT_SETTINGS: {
    masteryRepetitions: 3,
    maxNewPerDay: 10,
    maxReviewsPerDay: 100,
    maxNewEvolutionPerDay: 5,
    maxReviewsEvolutionPerDay: 50,
    maxNewReversePerDay: 10,
    maxReviewsReversePerDay: 100,
    evolutionCardsEnabled: true,
    playCryOnReveal: false,
    cryCardsEnabled: false,
    maxNewCryPerDay: 10,
    maxReviewsCryPerDay: 100,
  },
}));

import { loadSession, readSessionForExport, replaceSession } from "@/lib/review/persistence";
import { loadSettings, saveSettings } from "@/lib/settings/persistence";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_LIMITS: DailyLimits = {
  name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
  evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
  reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
  cry: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
};

const VALID_SETTINGS: UserSettings = {
  masteryRepetitions: 3,
  maxNewPerDay: 10,
  maxReviewsPerDay: 100,
  maxNewEvolutionPerDay: 5,
  maxReviewsEvolutionPerDay: 50,
  maxNewReversePerDay: 10,
  maxReviewsReversePerDay: 100,
  evolutionCardsEnabled: true,
  reverseEvolutionCardsEnabled: false,
  alternateFormsEnabled: false,
  playCryOnReveal: false,
  speakNameOnReveal: false,
  cryCardsEnabled: false,
  maxNewCryPerDay: 10,
  maxReviewsCryPerDay: 100,
  favouriteTheme: null,
  themeIntensity: "accents",
  retentionTarget: 0.9,
  practiceScope: { gens: [], types: [], presets: [] },
  miniGameBestScore: 0,
  seenStreakMilestones: [],
  earnedBadges: [],
  onboarding: {
    firstVisitOnboardingDismissed: false,
    welcomeDismissed: false,
    practiceHintDismissed: false,
    statsHintDismissed: false,
    settingsHintDismissed: false,
    installNudgeDismissed: false,
    audioHintDismissed: false,
    cardTypesHintDismissed: false,
    guestStorageNoticeDismissed: false,
    journeyMasteryExplainerDismissed: false,
    markWhatIKnowNudgeDismissed: false,
    practiceScopeNudgeDismissed: false,
    scopeEverOpened: false,
    practiceSessionsCount: 0,
    offlineDownloadNudgeDismissed: false,
    slowSpriteLoadCount: 0,
    pastureLongPressHintDismissed: false,
    higherOrLowerNudgeDismissed: false,
    guestSignUpNudgeDismissed: false,
    cardTypesDefaultOpenDismissed: false,
    masteryBlockersNudgeDismissed: false,
  },
  appVisitCount: 0,
  ttsVoice: null,
  ttsRate: 1,
  ttsVolume: 1,
  timezone: null,
  dateFormat: null,
  waitForAudioOnGrade: true,
  reverseFeedbackDelay: "default" as const,
  mobileNav: "bottom" as const,
  streakProtection: {
    balance: 0,
    spendDates: [],
    daysSinceLastEarn: 0,
    lastEarnCheckDate: null,
    protectionEvents: [],
    lastAcknowledgedProtectionEventDate: null,
  },
  verifiedTypedEntryMode: false,
  typedEntryStrictness: "lenient",
  typedEntryOnboardingShown: false,
  mcCardOnboardingShown: false,
  labsFlags: { ...DEFAULT_LABS_FLAGS },
  pokemonNameLocale: "en" as const,
  learningLocales: ["en"] as const,
  activePokemonNameLocale: "en" as const,
  pushNotificationHour: null,
  dismissedMtBannerLocales: [],
  removedLocales: [],
  streakNudgeEnabled: false,
  favouritePokemonId: null,
  heartedSpeciesIds: [],
  priorityNewSpeciesIds: [],
  favouriteThemeOfferedForId: null,
  learnFirstAskedSpeciesIds: [],
};

function makeMinimalCard(id: number): Record<string, unknown> {
  return {
    id,
    name: "bulbasaur",
    spriteUrl: "",
    cardType: "name",
    state: {
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      fsrsState: "new",
      dueDate: "2026-05-09",
      lastReview: null,
      firstSeen: null,
      learningStep: null,
      stepStartedAt: null,
    },
  };
}

function makeValidBackup(overrides: Partial<BackupFile> = {}): BackupFile {
  return {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    cards: [makeMinimalCard(SEED_POKEMON[0].id) as BackupFile["cards"][number]],
    limits: VALID_LIMITS,
    settings: VALID_SETTINGS,
    ...overrides,
  };
}

function makeBackupFile(data: unknown): File {
  const json = JSON.stringify(data);
  return new File([json], "backup.json", { type: "application/json" });
}

// ---------------------------------------------------------------------------
// isBackupFile
// ---------------------------------------------------------------------------

describe("isBackupFile", () => {
  it("accepts a valid BackupFile", () => {
    expect(isBackupFile(makeValidBackup())).toBe(true);
  });

  it("accepts a BackupFile with empty cards array", () => {
    expect(isBackupFile(makeValidBackup({ cards: [] }))).toBe(true);
  });

  it("rejects null", () => {
    expect(isBackupFile(null)).toBe(false);
  });

  it("rejects a primitive", () => {
    expect(isBackupFile("string")).toBe(false);
  });

  it("rejects when version is missing", () => {
    const { version: _v, ...rest } = makeValidBackup();
    expect(isBackupFile(rest)).toBe(false);
  });

  it("rejects when version is a wrong number", () => {
    expect(isBackupFile({ ...makeValidBackup(), version: 2 })).toBe(false);
  });

  it("rejects when version is a string", () => {
    expect(isBackupFile({ ...makeValidBackup(), version: "1" })).toBe(false);
  });

  it("rejects when cards is missing", () => {
    const { cards: _c, ...rest } = makeValidBackup();
    expect(isBackupFile(rest)).toBe(false);
  });

  it("rejects when a card is missing id", () => {
    const card = { ...makeMinimalCard(1) };
    delete (card as Record<string, unknown>).id;
    expect(isBackupFile(makeValidBackup({ cards: [card as BackupFile["cards"][number]] }))).toBe(false);
  });

  it("rejects when a card has an invalid cardType", () => {
    const card = { ...makeMinimalCard(1), cardType: "unknown" };
    expect(isBackupFile(makeValidBackup({ cards: [card as BackupFile["cards"][number]] }))).toBe(false);
  });

  it("rejects an evolution card with missing evolvesInto", () => {
    const card = { ...makeMinimalCard(1), cardType: "evolution" };
    expect(isBackupFile(makeValidBackup({ cards: [card as BackupFile["cards"][number]] }))).toBe(false);
  });

  it("accepts an evolution card with the new edge shape (postEvoId-keyed)", () => {
    const card = {
      ...makeMinimalCard(1_500_001),
      cardType: "evolution",
      postEvoId: 2,
    };
    expect(isBackupFile(makeValidBackup({ cards: [card as unknown as BackupFile["cards"][number]] }))).toBe(true);
  });

  it("accepts an evolution card with legacy evolvesInto shape (gets filtered on import)", () => {
    const card = {
      ...makeMinimalCard(1),
      cardType: "evolution",
      evolvesInto: [{ name: "ivysaur", spriteUrl: "" }],
    };
    expect(isBackupFile(makeValidBackup({ cards: [card as unknown as BackupFile["cards"][number]] }))).toBe(true);
  });

  it("accepts an evolution card with legacy evolvesIntoNames shape", () => {
    const card = {
      ...makeMinimalCard(1),
      cardType: "evolution",
      evolvesIntoNames: ["ivysaur"],
    };
    expect(isBackupFile(makeValidBackup({ cards: [card as unknown as BackupFile["cards"][number]] }))).toBe(true);
  });

  it("rejects when a card state is missing dueDate", () => {
    const card = {
      ...makeMinimalCard(1),
      state: { reps: 0, scheduledDays: 0 },
    };
    expect(isBackupFile(makeValidBackup({ cards: [card as BackupFile["cards"][number]] }))).toBe(false);
  });

  it("rejects when limits is missing", () => {
    const { limits: _l, ...rest } = makeValidBackup();
    expect(isBackupFile(rest)).toBe(false);
  });

  it("rejects when limits.name is malformed", () => {
    expect(
      isBackupFile({
        ...makeValidBackup(),
        limits: { name: { maxNewPerDay: "10" }, evolution: VALID_LIMITS.evolution },
      }),
    ).toBe(false);
  });

  it("rejects when limits.evolution is missing", () => {
    expect(
      isBackupFile({
        ...makeValidBackup(),
        limits: { name: VALID_LIMITS.name },
      }),
    ).toBe(false);
  });

  it("rejects when settings is missing", () => {
    const { settings: _s, ...rest } = makeValidBackup();
    expect(isBackupFile(rest)).toBe(false);
  });

  it("rejects when a settings field is missing", () => {
    const { masteryRepetitions: _m, ...badSettings } = VALID_SETTINGS;
    expect(isBackupFile(makeValidBackup({ settings: badSettings as UserSettings }))).toBe(false);
  });

  it("rejects when a settings field is not a number", () => {
    expect(
      isBackupFile(makeValidBackup({ settings: { ...VALID_SETTINGS, maxNewPerDay: "10" } as unknown as UserSettings })),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// exportProgress
// ---------------------------------------------------------------------------

describe("exportProgress", () => {
  let capturedBlob: Blob | undefined;
  let capturedFilename: string;

  const mockAnchor = {
    href: "",
    download: "",
    click: vi.fn(),
  };

  beforeEach(() => {
    capturedBlob = undefined;
    capturedFilename = "";
    mockAnchor.href = "";
    mockAnchor.download = "";
    mockAnchor.click.mockReset();

    vi.mocked(readSessionForExport).mockResolvedValue({
      ok: true,
      session: {
        cards: [makeMinimalCard(SEED_POKEMON[0].id) as BackupFile["cards"][number]],
        limits: VALID_LIMITS,
      },
    });
    vi.mocked(loadSettings).mockReturnValue(VALID_SETTINGS);

    vi.stubGlobal("window", { localStorage: {} });
    vi.stubGlobal("document", {
      createElement: () => mockAnchor,
    });
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => {
        capturedBlob = blob;
        return "blob:mock";
      },
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a no-op when window is undefined (SSR guard)", async () => {
    vi.stubGlobal("window", undefined);
    await expect(exportProgress()).resolves.toEqual({ ok: true });
    expect(capturedBlob).toBeUndefined();
  });

  it("produces a Blob that deserialises to a valid BackupFile", async () => {
    await expect(exportProgress()).resolves.toEqual({ ok: true });
    expect(capturedBlob).toBeDefined();
    const text = await capturedBlob!.text();
    const parsed = JSON.parse(text);
    expect(isBackupFile(parsed)).toBe(true);
  });

  it("uses an empty card array when readSessionForExport confirms no stored session", async () => {
    vi.mocked(readSessionForExport).mockResolvedValue({ ok: true, session: null });
    await expect(exportProgress()).resolves.toEqual({ ok: true });
    const text = await capturedBlob!.text();
    const parsed = JSON.parse(text) as BackupFile;
    expect(parsed.cards).toEqual([]);
  });

  it("returns read-failed and downloads nothing when readSessionForExport fails (#2474)", async () => {
    vi.mocked(readSessionForExport).mockResolvedValue({ ok: false, reason: "idb-failed" });
    await expect(exportProgress()).resolves.toEqual({ ok: false, reason: "read-failed" });
    expect(capturedBlob).toBeUndefined();
    expect(mockAnchor.click).not.toHaveBeenCalled();
  });

  it("buildBackupPayload builds a valid BackupFile and ISO-dated filename", () => {
    const fixed = new Date("2026-05-11T12:00:00.000Z");
    const { backup, filename } = buildBackupPayload(null, VALID_SETTINGS, fixed);
    expect(isBackupFile(backup)).toBe(true);
    expect(backup.cards).toEqual([]);
    expect(backup.exportedAt).toBe("2026-05-11T12:00:00.000Z");
    expect(filename).toBe("poke-memory-backup-2026-05-11.json");
  });

  it("filename contains today's ISO date", async () => {
    await exportProgress();
    capturedFilename = mockAnchor.download;
    const today = new Date().toISOString().slice(0, 10);
    expect(capturedFilename).toContain(today);
    expect(capturedFilename).toMatch(/\.json$/);
  });

  it("calls URL.revokeObjectURL after creating the download", async () => {
    vi.useFakeTimers();
    const mockRevoke = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => {
        capturedBlob = blob;
        return "blob:mock";
      },
      revokeObjectURL: mockRevoke,
    });
    await exportProgress();
    vi.runAllTimers();
    expect(mockRevoke).toHaveBeenCalledWith("blob:mock");
    vi.useRealTimers();
  });
});

// ---------------------------------------------------------------------------
// validateBackup + applyBackup
// ---------------------------------------------------------------------------

describe("validateBackup + applyBackup", () => {
  beforeEach(() => {
    vi.mocked(loadSession).mockReset().mockResolvedValue(null);
    vi.mocked(loadSettings).mockReset().mockReturnValue(VALID_SETTINGS);
    vi.mocked(replaceSession).mockReset().mockResolvedValue({ ok: true });
    vi.mocked(saveSettings).mockReset();
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: vi.fn() } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns { ok: true } with sanitised data for a valid file", async () => {
    const validId = SEED_POKEMON[0].id;
    const card = {
      ...makeMinimalCard(validId),
      state: { ...makeMinimalCard(validId).state as Record<string, unknown>, stepStartedAt: 12345 },
    };
    const backup = makeValidBackup({ cards: [card as BackupFile["cards"][number]] });
    const result = await validateBackup(makeBackupFile(backup));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    // stepStartedAt must be nulled out on every card
    expect(result.data.cards[0].state.stepStartedAt).toBeNull();
    expect(result.data.settings).toEqual(VALID_SETTINGS);
    // applyBackup commits the validated data
    await applyBackup(result.data);
    expect(vi.mocked(replaceSession)).toHaveBeenCalledOnce();
    const savedSession = vi.mocked(replaceSession).mock.calls[0][0];
    expect(savedSession.cards[0].state.stepStartedAt).toBeNull();
    expect(vi.mocked(saveSettings)).toHaveBeenCalledWith(VALID_SETTINGS);
  });

  it("accepts a valid evolution card ID from SEED_EVOLUTION_CARDS", async () => {
    const evoCard = SEED_EVOLUTION_CARDS[0];
    const card = {
      ...makeMinimalCard(evoCard.id),
      cardType: "evolution",
      postEvoId: evoCard.postEvoId,
    };
    const backup = makeValidBackup({ cards: [card as unknown as BackupFile["cards"][number]] });
    const result = await validateBackup(makeBackupFile(backup));
    expect(result.ok).toBe(true);
  });

  it("returns { ok: false } for invalid JSON", async () => {
    const file = new File(["{{not json"], "backup.json", { type: "application/json" });
    const result = await validateBackup(file);
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: string }).error).toBe(
      "This file isn't a valid poke-memory backup.",
    );
  });

  it("returns { ok: false } with version-specific message for wrong version", async () => {
    const backup = { ...makeValidBackup(), version: 99 };
    const result = await validateBackup(makeBackupFile(backup));
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: string }).error).toContain("99");
    expect((result as { ok: false; error: string }).error).toContain("isn't supported");
  });

  it("returns { ok: false } for unknown card ID", async () => {
    const unknownId = 9999;
    const backup = makeValidBackup({
      cards: [makeMinimalCard(unknownId) as BackupFile["cards"][number]],
    });
    const result = await validateBackup(makeBackupFile(backup));
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: string }).error).toBe(
      "This file isn't a valid poke-memory backup.",
    );
  });

  it("returns { ok: false } for malformed backup shape (missing limits)", async () => {
    const { limits: _l, ...backup } = makeValidBackup();
    const result = await validateBackup(makeBackupFile(backup));
    expect(result.ok).toBe(false);
  });

  it("does not call replaceSession or saveSettings when validation fails", async () => {
    const file = new File(["{}"], "backup.json", { type: "application/json" });
    await validateBackup(file);
    expect(vi.mocked(replaceSession)).not.toHaveBeenCalled();
    expect(vi.mocked(saveSettings)).not.toHaveBeenCalled();
  });

  it("preserves other state fields when nulling stepStartedAt", async () => {
    const validId = SEED_POKEMON[0].id;
    const state = {
      ...(makeMinimalCard(validId).state as Record<string, unknown>),
      reps: 5,
      scheduledDays: 10,
      difficulty: 4,
      stepStartedAt: 99999,
    };
    const card = { ...makeMinimalCard(validId), state };
    const backup = makeValidBackup({ cards: [card as BackupFile["cards"][number]] });
    const result = await validateBackup(makeBackupFile(backup));
    if (!result.ok) throw new Error("unreachable");
    expect(result.data.cards[0].state.stepStartedAt).toBeNull();
    expect(result.data.cards[0].state.reps).toBe(5);
    expect(result.data.cards[0].state.scheduledDays).toBe(10);
    expect(result.data.cards[0].state.difficulty).toBe(4);
  });

  // #2459: two copies of one card, one new and one graded, and no way to tell
  // which holds the player's progress.
  function named(locale: string | undefined, reps: number, cardType = "name") {
    const id = SEED_POKEMON[0].id;
    const base = makeMinimalCard(id);
    return {
      ...base,
      cardType,
      ...(cardType === "reverse" ? { pokemonId: id } : {}),
      locale,
      state: { ...(base.state as Record<string, unknown>), reps },
    } as unknown as BackupFile["cards"][number];
  }

  it.each([
    ["the same locale", named("ja", 0), named("ja", 5)],
    ["no locale and English, which are the same", named(undefined, 0), named("en", 5)],
  ])("rejects two copies of one card with %s", async (_name, a, b) => {
    const result = await validateBackup(makeBackupFile(makeValidBackup({ cards: [a, b] })));
    expect(result).toEqual({ ok: false, error: "This file isn't a valid poke-memory backup." });
  });

  it("accepts one species in two locales and as two card types", async () => {
    const cards = [named("en", 1), named("ja", 2), named("en", 3, "reverse")];
    const result = await validateBackup(makeBackupFile(makeValidBackup({ cards })));
    expect(result.ok).toBe(true);
  });

  it("accepts every name, reverse and evolution card the app builds, in every language", async () => {
    const cards = (["en", "ja", "zh-Hans", "zh-Hant"] as const).flatMap((locale) =>
      buildSession(SEED_POKEMON, SEED_EVOLUTION_CARDS, undefined, {
        locale,
        reverseEnabled: true,
        evolutionEnabled: true,
      }),
    );
    const result = await validateBackup(makeBackupFile(makeValidBackup({ cards })));
    expect(result.ok).toBe(true);
  });
});
