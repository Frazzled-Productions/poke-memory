/**
 * Practice's badge save, with the real settings, streak and protection code: a
 * grade that completes a badge must keep whatever else was saved around it
 * (#2352). Only the session, the grade log and the seed are faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { renderWithIntl, screen, waitFor } from "@/components/test-utils/renderWithIntl";
import { ReviewSession } from "@/components/review/ReviewSession";
import { StreakBadge } from "@/components/review/StreakBadge";
import { SEED_POKEMON } from "@/lib/pokemon/seed";
import { loadSession, saveSession } from "@/lib/review/persistence";
import { buildSession, DEFAULT_LIMITS, todayString } from "@/lib/review/session";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  SETTINGS_SAVED_EVENT,
  type UserSettings,
} from "@/lib/settings/persistence";
import { DEFAULT_STREAK_PROTECTION, EARN_INTERVAL_DAYS } from "@/lib/streak/tokens";
import { addDaysToIsoDate } from "@/lib/utils/dates";

const seed = vi.hoisted(() => ({ value: null as unknown }));

vi.mock("@/lib/pokemon/SeedContext", () => ({ useSeed: () => ({ seed: seed.value, error: null, retry: () => {} }) }));
vi.mock("@/lib/auth/AuthContext", () => ({ useAuth: () => ({ user: null, db: null, loading: false }) }));
vi.mock("@/components/favourite/usePartner", () => ({ usePartner: () => null }));
vi.mock("@/lib/sprites/decode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sprites/decode")>()),
  decodeSpriteUrls: async () => {},
  warmDecodeSprites: () => {},
}));
vi.mock("@/lib/review/persistence", async (original) => ({
  ...(await original<typeof import("@/lib/review/persistence")>()),
  loadSession: vi.fn(),
  saveSession: vi.fn(),
}));
vi.mock("@/lib/gradelog/persistence", async (original) => ({
  ...(await original<typeof import("@/lib/gradelog/persistence")>()),
  loadGradeLog: async () => [],
  appendGradeEntry: async () => ({ occurredAt: Date.now() }),
}));

// Brock's two Pokémon: with both mastered, the Boulder Badge is earned.
const ROSTER = SEED_POKEMON.filter((p) => p.id === 74 || p.id === 95);
const today = todayString(new Date());

beforeEach(() => {
  localStorage.clear();
  seed.value = { seedPokemon: ROSTER, seedEvolutionCards: [], seedReverseEvolutionCards: [] };
  const mastered = {
    stability: 40,
    difficulty: 5,
    elapsedDays: 40,
    scheduledDays: 40,
    reps: 5,
    fsrsState: "review" as const,
    dueDate: "2099-01-01",
    lastReview: addDaysToIsoDate(today, -20),
    firstSeen: "2026-01-01",
  };
  const cards = buildSession(ROSTER, [], undefined, { reverseEnabled: true }).map((card) => ({
    ...card,
    // Everything is mastered but one name card, due today and one grade short.
    state:
      card.cardType === "name" && card.id === 95
        ? { ...card.state, ...mastered, stability: 20, scheduledDays: 20, dueDate: today }
        : { ...card.state, ...mastered },
  }));
  vi.mocked(loadSession).mockResolvedValue({ cards, limits: DEFAULT_LIMITS });
  vi.mocked(saveSession).mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => localStorage.clear());

async function completeTheBadge() {
  const user = userEvent.setup();
  renderWithIntl(
    <>
      <StreakBadge />
      <ReviewSession />
    </>,
  );
  await user.click(await screen.findByRole("button", { name: /reveal/i }));
  await user.click(screen.getByRole("button", { name: /easy/i }));
  await waitFor(() => expect(loadSettings().earnedBadges.map((b) => b.id)).toEqual(["boulder-badge"]));
}

describe("a grade that completes a badge", () => {
  it("keeps the token the same grade earns", async () => {
    const yesterday = addDaysToIsoDate(today, -1);
    localStorage.setItem("poke-memory:streak:v1", JSON.stringify([yesterday]));
    saveSettings({
      ...DEFAULT_SETTINGS,
      streakProtection: {
        ...DEFAULT_STREAK_PROTECTION,
        daysSinceLastEarn: EARN_INTERVAL_DAYS - 1,
        lastEarnCheckDate: yesterday,
      },
    });

    // Watch every save, not only the last: StreakBadge earns a lost token again on
    // the next save, but AutoSyncOnChange pushes each one, the loss included.
    const balances: number[] = [];
    const onSave = (e: Event) =>
      balances.push((e as CustomEvent<UserSettings>).detail.streakProtection.balance);
    window.addEventListener(SETTINGS_SAVED_EVENT, onSave);
    await completeTheBadge();
    window.removeEventListener(SETTINGS_SAVED_EVENT, onSave);

    const earnedAt = balances.indexOf(1);
    expect(earnedAt).toBeGreaterThanOrEqual(0);
    expect(balances.slice(earnedAt)).not.toContain(0);
    expect(loadSettings().streakProtection).toMatchObject({
      balance: 1,
      daysSinceLastEarn: 0,
      lastEarnCheckDate: today,
    });
  });

  it("keeps a setting saved between the grade and the badge save", async () => {
    saveSettings(DEFAULT_SETTINGS);
    // The session save runs after the grade has read settings.
    vi.mocked(saveSession).mockImplementation(async () => {
      saveSettings({ ...loadSettings(), maxNewPerDay: 33 });
      return { ok: true };
    });

    await completeTheBadge();

    expect(loadSettings().maxNewPerDay).toBe(33);
  });
});
