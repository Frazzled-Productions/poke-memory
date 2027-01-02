/**
 * Integration regression tests for #2335:
 *   "A failed first cloud check on sign-in counts as an empty cloud"
 *
 * Unlike `app/auth/callback-complete/page.test.tsx`, this file uses the REAL
 * `hasCloudData` implementation from `@/lib/sync/cloud` against a failing
 * DataClient so we verify end-to-end that a network/HTTP/thrown error on the
 * first cloud check renders "Could not reach the cloud" with Retry rather than
 * pushing local cards, stamping ownerUserId, or redirecting home.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { renderWithIntl } from "@/components/test-utils/renderWithIntl";
import type { DataClient } from "@/lib/db/client";
import type { CloudRow } from "@/lib/sync/cloud";

const mockRouterReplace = vi.fn();
const STABLE_ROUTER = { replace: mockRouterReplace };
vi.mock("next/navigation", () => ({
  useRouter: () => STABLE_ROUTER,
}));

const mockUseAuth = vi.fn(() => ({
  user: null as null | { id: string },
  loading: false,
  db: null as null | DataClient,
}));
vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({ anyFlagOn: false }),
}));

// Keep the REAL `hasCloudData` from `@/lib/sync/cloud`; only spy/stub
// `pullSession` and `pushSession` so we can observe calls and drive retry.
const mockPullSession = vi.fn<(...args: unknown[]) => Promise<CloudRow[] | null>>();
const mockPushSession = vi.fn<(...args: unknown[]) => Promise<boolean>>();
vi.mock("@/lib/sync/cloud", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sync/cloud")>();
  return {
    ...actual,
    pullSession: (...args: unknown[]) => mockPullSession(...args),
    pushSession: (...args: unknown[]) => mockPushSession(...args),
  };
});

const mockSaveSyncStatus = vi.fn();
vi.mock("@/lib/sync/persistence", () => ({
  loadSyncStatus: vi.fn(() => ({ ownerUserId: null, claimPending: false })),
  saveSyncStatus: (...args: unknown[]) => mockSaveSyncStatus(...args),
}));

const mockReadSession = vi.fn();
vi.mock("@/lib/review/persistence", () => ({
  readSession: () => mockReadSession(),
}));

const STABLE_SEED = {
  seedPokemon: [],
  seedEvolutionCards: [],
  seedReverseEvolutionCards: [],
};
vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => ({ seed: STABLE_SEED, error: null, retry: vi.fn() }),
}));

vi.mock("@/lib/settings/persistence", () => ({
  loadSettings: vi.fn(() => ({})),
}));

vi.mock("@/lib/sync/settings", () => ({
  pullUserSettingsRow: vi.fn(async () => null),
  pullRegionalPrefs: vi.fn(async () => null),
  pushSettings: vi.fn(async () => true),
  pushRegionalPrefs: vi.fn(async () => true),
}));

vi.mock("@/lib/sync/streak", () => ({
  pullStreak: vi.fn(async () => null),
  pushStreak: vi.fn(async () => true),
}));

vi.mock("@/lib/sync/gradeLog", () => ({
  pullGradeLog: vi.fn(async () => null),
  pushGradeLog: vi.fn(async () => true),
}));

vi.mock("@/lib/streak/persistence", () => ({
  loadStreakData: vi.fn(() => []),
}));

vi.mock("@/lib/gradelog/persistence", () => ({
  loadGradeLog: vi.fn(async () => []),
}));

import CallbackCompletePage from "./page";

const FAKE_USER = { id: "00000000-0000-0000-0000-000000000001" };

function makeClient(
  respond: () => Promise<{ count: number | null; error: { code: string; message: string; details: null; hint: null } | null }>,
): DataClient {
  const builder = {
    select: () => builder,
    eq: () => builder,
    limit: () => respond(),
  };
  return {
    from: () => builder,
  } as unknown as DataClient;
}

function makeReviewedCard() {
  return {
    id: 1,
    speciesId: 1,
    isDefaultForm: true,
    formCategory: "default" as const,
    formSlug: null,
    displayName: "Bulbasaur",
    cardType: "name" as const,
    subjectKey: "1",
    name: "Bulbasaur",
    spriteUrl: "",
    types: ["grass" as const],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "",
    flavorTexts: [""],
    evolutionChain: [],
    height: 7,
    weight: 69,
    baseExperience: 64,
    genus: "Seed Pokémon",
    generation: "generation-i",
    captureRate: null,
    baseHappiness: null,
    growthRate: null,
    habitat: null,
    genderRate: null,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    state: {
      stability: 5,
      difficulty: 5,
      elapsedDays: 1,
      scheduledDays: 5,
      reps: 2,
      lapses: 0,
      fsrsState: "review" as const,
      dueDate: "2026-05-20",
      lastReview: "2026-05-15",
      firstSeen: "2026-05-10",
      learningStep: null,
      stepStartedAt: null,
      hiddenSince: null,
      seenInPasture: false,
    },
  };
}

function makeCloudRow(): CloudRow {
  return {
    card_type: "name",
    subject_key: "2",
    locale: "en",
    stability: 10,
    difficulty: 5,
    elapsed_days: 5,
    scheduled_days: 10,
    reps: 3,
    lapses: 0,
    fsrs_state: "review",
    due_date: "2026-05-25",
    last_review: "2026-05-15",
    first_seen: "2026-05-01",
    hidden_since: null,
    seen_in_pasture: false,
    updated_at: "2026-05-15T12:00:00Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPushSession.mockResolvedValue(true);
  mockPullSession.mockResolvedValue([makeCloudRow()]);
});

describe("CallbackCompletePage - failed first cloud check (#2335)", () => {
  it("shows the error screen without pushing or stamping ownerUserId when local cards exist and the cloud count query returns an error", async () => {
    const failingDb = makeClient(async () => ({
      count: null,
      error: { code: "HTTP_502", message: "Bad Gateway", details: null, hint: null },
    }));
    mockUseAuth.mockReturnValue({ user: FAKE_USER, loading: false, db: failingDb });
    mockReadSession.mockResolvedValue({
      ok: true,
      session: { cards: [makeReviewedCard()], limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 } },
    });

    renderWithIntl(<CallbackCompletePage />);

    expect(await screen.findByText("Could not reach the cloud")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(mockPushSession).not.toHaveBeenCalled();
    expect(mockSaveSyncStatus).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it("shows the error screen without stamping ownerUserId or redirecting when no local cards exist and the cloud count query throws", async () => {
    const throwingDb = makeClient(async () => {
      throw new TypeError("Failed to fetch");
    });
    mockUseAuth.mockReturnValue({ user: FAKE_USER, loading: false, db: throwingDb });
    mockReadSession.mockResolvedValue({ ok: true, session: null });

    renderWithIntl(<CallbackCompletePage />);

    expect(await screen.findByText("Could not reach the cloud")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(mockSaveSyncStatus).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it("recovers into the conflict picker when Retry succeeds after a transient first-check failure", async () => {
    let attempts = 0;
    const flakyDb = makeClient(async () => {
      attempts += 1;
      if (attempts === 1) {
        return {
          count: null,
          error: { code: "NETWORK_ERROR", message: "Offline", details: null, hint: null },
        };
      }
      return { count: 1, error: null };
    });
    mockUseAuth.mockReturnValue({ user: FAKE_USER, loading: false, db: flakyDb });
    mockReadSession.mockResolvedValue({
      ok: true,
      session: { cards: [makeReviewedCard()], limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 } },
    });

    const user = userEvent.setup();
    renderWithIntl(<CallbackCompletePage />);

    const retryBtn = await screen.findByRole("button", { name: "Retry" });
    expect(mockPushSession).not.toHaveBeenCalled();
    expect(mockSaveSyncStatus).not.toHaveBeenCalled();

    await user.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText("Sync conflict")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Keep local" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep cloud" })).toBeInTheDocument();
    expect(mockPushSession).not.toHaveBeenCalled();
  });

  it("shows the error screen when hasCloudData succeeds with true but pullSession fails (returns null)", async () => {
    const db = makeClient(async () => ({ count: 1, error: null }));
    mockUseAuth.mockReturnValue({ user: FAKE_USER, loading: false, db });
    mockReadSession.mockResolvedValue({ ok: true, session: null });
    mockPullSession.mockResolvedValue(null);

    renderWithIntl(<CallbackCompletePage />);

    expect(await screen.findByText("Could not reach the cloud")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(mockSaveSyncStatus).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it.each([
    ["negative (-1)", -1],
    ["fractional (0.5)", 0.5],
    ["fractional (1.5)", 1.5],
  ])("shows Retry without pushing or stamping ownerUserId when the cloud count query returns %s", async (_label, badCount) => {
    const malformedDb = makeClient(async () => ({
      count: badCount,
      error: null,
    }));
    mockUseAuth.mockReturnValue({ user: FAKE_USER, loading: false, db: malformedDb });
    mockReadSession.mockResolvedValue({
      ok: true,
      session: { cards: [makeReviewedCard()], limits: { maxNewPerDay: 10, maxReviewsPerDay: 100 } },
    });

    renderWithIntl(<CallbackCompletePage />);

    expect(await screen.findByText("Could not reach the cloud")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(mockPushSession).not.toHaveBeenCalled();
    expect(mockSaveSyncStatus).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });
});
