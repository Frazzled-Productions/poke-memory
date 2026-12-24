/**
 * Every flow that swaps this device's data for another copy, run through the real
 * page or component with real local persistence: Keep local and Keep cloud at
 * sign-in, and Restore from cloud (#2353, #2317). Only the network and the
 * providers are faked.
 *
 * Two rules: device-only settings never cross, and a failed save changes nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/components/test-utils/renderWithIntl";
import CallbackCompletePage from "@/app/auth/callback-complete/page";
import { ForcePullSection } from "@/components/settings/ForcePullSection";
import { SEED_POKEMON } from "@/lib/pokemon/seed";
import { buildSession, DEFAULT_LIMITS } from "@/lib/review/session";
import { loadSession, saveSession } from "@/lib/review/persistence";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings/persistence";
import { loadStreakData, saveStreakData } from "@/lib/streak/persistence";
import { loadSyncStatus } from "@/lib/sync/persistence";
import { __resetForTests } from "@/lib/idb/db";
import { KEY_GRADE_LOG, KEY_REVIEW_SESSION, KEY_SETTINGS } from "@/lib/storage/keys";
import { loadGradeLog } from "@/lib/gradelog/persistence";
import { pullAndMerge } from "@/lib/sync/pullAndMerge";
import { restoreBackupSignedIn } from "@/lib/sync/restoreBackup";
import type { CloudRow } from "@/lib/sync/cloud";
import type { DataClient } from "@/lib/db/client";

const { cloud, router, seed, auth } = vi.hoisted(() => ({
  cloud: {
    rows: [] as unknown[],
    settings: null as Record<string, unknown> | null,
    pushed: vi.fn(async () => true),
  },
  router: { replace: vi.fn() },
  seed: { current: null as unknown },
  auth: { user: { id: "user-1" }, db: {} as unknown, loading: false },
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/auth/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/superuser/SuperuserContext", () => ({ useSuperuser: () => ({ anyFlagOn: false }) }));
vi.mock("@/lib/pokemon/SeedContext", () => ({ useSeed: () => ({ seed: seed.current }) }));
vi.mock("@/lib/sync/cloud", async (original) => ({
  ...(await original<typeof import("@/lib/sync/cloud")>()),
  hasCloudData: async () => cloud.rows.length > 0,
  pullSession: async () => cloud.rows,
  pushSession: async () => true,
}));
vi.mock("@/lib/sync/settings", async (original) => ({
  ...(await original<typeof import("@/lib/sync/settings")>()),
  pullUserSettingsRow: async () => ({
    settings: cloud.settings,
    updatedAt: "2026-05-20T00:00:00.000Z",
    lastResetAt: null,
  }),
  pullSettingsWithTimestamp: async () => ({
    settings: cloud.settings,
    updatedAt: "2026-05-20T00:00:00.000Z",
  }),
  pullLastResetAt: async () => ({ lastResetAt: null }),
  pullRegionalPrefs: async () => ({
    timezone: "Asia/Tokyo",
    dateFormat: null,
    pushNotificationHour: 19,
  }),
  pushRegionalPrefs: async () => true,
  pushSettings: cloud.pushed,
}));
vi.mock("@/lib/sync/streak", async (original) => ({
  ...(await original<typeof import("@/lib/sync/streak")>()),
  pullStreak: async () => ["2026-05-19", "2026-05-20"],
  pushStreak: async () => true,
}));
vi.mock("@/lib/sync/gradeLog", async (original) => ({
  ...(await original<typeof import("@/lib/sync/gradeLog")>()),
  pullGradeLog: async () => null,
  pushGradeLog: async () => true,
}));

const SEED = SEED_POKEMON.slice(0, 3);

function cloudRow(subjectKey: string, locale: string, reps: number): CloudRow {
  return {
    card_type: "name",
    subject_key: subjectKey,
    locale,
    stability: 5,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: 5,
    reps,
    lapses: 0,
    fsrs_state: "review",
    due_date: "2026-05-25",
    last_review: "2026-05-20",
    first_seen: "2026-05-01",
    hidden_since: null,
    seen_in_pasture: false,
    updated_at: "2026-05-20T00:00:00.000Z",
  } as unknown as CloudRow;
}

const quota = () => new DOMException("full", "QuotaExceededError");

/** Makes `localStorage.setItem` throw a quota error for one key. */
function failLocalStorage(key: string) {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k, v) {
    if (k === key) throw quota();
    real.call(this, k, v);
  });
}

/** Makes the next IndexedDB write of the session fail. */
function failIndexedDb() {
  const real = IDBObjectStore.prototype.put;
  let failed = false;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, v, k) {
    if (k === KEY_REVIEW_SESSION && !failed) {
      failed = true;
      throw quota();
    }
    return real.call(this, v, k);
  });
}

/** Makes the next IndexedDB read of `key` fail. */
function failOneRead(key: string) {
  const real = IDBObjectStore.prototype.get;
  let failed = false;
  vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
    if (k === key && !failed) {
      failed = true;
      throw new DOMException("read failed", "UnknownError");
    }
    return real.call(this, k);
  });
}

/** Stands in for a page load: IndexedDB is tried again. */
const reload = () => __resetForTests();

/** What the open page reads now. Call `reload()` first for what a page load reads. */
async function snapshot() {
  return {
    cards: (await loadSession())?.cards.map((c) => [c.cardType, c.subjectKey, c.locale, c.state.reps]),
    settings: loadSettings(),
    streak: loadStreakData(),
    status: loadSyncStatus(),
  };
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(window, "confirm").mockReturnValue(true);
  localStorage.clear();
  router.replace.mockClear();
  cloud.pushed.mockClear();
  seed.current = { seedPokemon: SEED, seedEvolutionCards: [], seedReverseEvolutionCards: [] };
  cloud.rows = [cloudRow("1", "en", 9), cloudRow("2", "zh-Hans", 4)];
  // Another device's copy, with device-only keys an older version pushed.
  cloud.settings = {
    maxNewPerDay: 7,
    appVisitCount: 41,
    activePokemonNameLocale: "zh-Hans",
    pokemonNameLocale: "zh-Hans",
    learningLocales: ["en", "zh-Hans"],
    removedLocales: ["zh-Hant"],
  };
  saveSettings({
    ...DEFAULT_SETTINGS,
    maxNewPerDay: 22,
    appVisitCount: 3,
    learningLocales: ["en", "ja"],
    activePokemonNameLocale: "ja",
  });
  saveStreakData(["2026-05-30"]);
  const cards = buildSession(SEED, [], new Date("2026-05-30"), { locale: "ja" });
  cards[0].state = { ...cards[0].state, reps: 2, lastReview: "2026-05-30", firstSeen: "2026-05-30" };
  await saveSession({ cards, limits: DEFAULT_LIMITS });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function keep(side: "local" | "cloud") {
  renderWithIntl(<CallbackCompletePage />);
  await userEvent.click(await screen.findByRole("button", { name: `Keep ${side}` }));
}

async function restoreFromCloud() {
  renderWithIntl(<ForcePullSection db={{} as DataClient} userId="user-1" />);
  await userEvent.click(screen.getByRole("button", { name: /force pull from cloud/i }));
}

describe("Keep local", () => {
  it("pushes this device's settings without its device-only keys, and keeps cloud tombstones", async () => {
    await keep("local");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));

    const patch = (cloud.pushed.mock.calls as unknown[][])[0][2] as Record<string, unknown>;
    expect(patch.maxNewPerDay).toBe(22);
    expect(patch).not.toHaveProperty("appVisitCount");
    expect(patch).not.toHaveProperty("activePokemonNameLocale");
    expect(patch.removedLocales).toEqual(["zh-Hant"]);
    expect(patch.learningLocales).toEqual(["en", "ja", "zh-Hans"]);
  });

  it("does not drop a language this device is learning because the cloud once removed it", async () => {
    cloud.settings = { ...cloud.settings, removedLocales: ["ja"] };
    await keep("local");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));

    const patch = (cloud.pushed.mock.calls as unknown[][])[0][2] as Record<string, unknown>;
    expect(patch.learningLocales).toContain("ja");
    expect(patch.removedLocales).toEqual([]);
  });
});

describe.each([
  ["Keep cloud", () => keep("cloud"), () => waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"))],
  ["Restore from cloud", restoreFromCloud, () => screen.findByText(/stats updated from cloud/i)],
] as const)("%s", (_name, run, done) => {
  it("takes the cloud's settings but keeps this device's own visit count and active language", async () => {
    await run();
    await done();

    expect(loadSettings()).toMatchObject({
      maxNewPerDay: 7,
      appVisitCount: 3,
      activePokemonNameLocale: "ja",
      pokemonNameLocale: "ja",
      learningLocales: ["en", "zh-Hans", "ja"],
      removedLocales: ["zh-Hant"],
      timezone: "Asia/Tokyo",
      pushNotificationHour: 19,
      mobileNav: DEFAULT_SETTINGS.mobileNav,
    });
  });

  it("keeps the cloud's progress in every language, not only the active one", async () => {
    await run();
    await done();

    const cards = (await loadSession())!.cards;
    const reps = (key: string, locale: string) =>
      cards.find((c) => c.cardType === "name" && c.subjectKey === key && c.locale === locale)?.state.reps;
    expect(reps("1", "en")).toBe(9);
    expect(reps("2", "zh-Hans")).toBe(4);
  });

  it.each([
    [
      "the cards cannot be saved anywhere",
      () => {
        failIndexedDb();
        failLocalStorage(KEY_REVIEW_SESSION);
      },
    ],
    ["the cards only reach the localStorage fallback", failIndexedDb],
    ["the settings cannot be saved", () => failLocalStorage(KEY_SETTINGS)],
  ])("changes nothing when %s", async (_what, breakStorage) => {
    const before = await snapshot();
    breakStorage();
    await run();
    await screen.findByText(/^(could not reach the cloud|pull failed)/i);

    // The page stays open, so it must still see everything, as a reload must.
    expect(await snapshot()).toEqual(before);
    await reload();
    expect(await snapshot()).toEqual(before);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("keeps grades made on the open page after a failure", async () => {
    failIndexedDb();
    await run();
    await screen.findByText(/^(could not reach the cloud|pull failed)/i);

    const session = (await loadSession())!;
    session.cards[1].state = { ...session.cards[1].state, reps: 6 };
    expect(await saveSession(session)).toEqual({ ok: true });
    await reload();
    expect((await loadSession())!.cards[1].state.reps).toBe(6);
  });

  it("replaces cards and settings together when tried again on the open page", async () => {
    failIndexedDb();
    await run();
    await screen.findByText(/^(could not reach the cloud|pull failed)/i);

    if (screen.queryByRole("button", { name: "Retry" })) {
      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      await userEvent.click(await screen.findByRole("button", { name: "Keep cloud" }));
    } else {
      await userEvent.click(screen.getByRole("button", { name: /force pull from cloud/i }));
    }
    await done();
    await reload();
    expect((await loadSession())!.cards.some((c) => c.state.reps === 9)).toBe(true);
    expect(loadSettings().maxNewPerDay).toBe(7);
  });
});

describe("sign-in after a failed Keep cloud", () => {
  it("offers the choice again on Retry when both stores were full", async () => {
    failIndexedDb();
    failLocalStorage(KEY_REVIEW_SESSION);
    await keep("cloud");
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("button", { name: "Keep local" })).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    expect(loadSettings().maxNewPerDay).toBe(22);
  });
});

describe("a signed-in backup restore", () => {
  it("leaves the open page and the next load as they were when the cards are refused", async () => {
    const before = await snapshot();
    const cards = buildSession(SEED, [], new Date("2026-05-30"), { locale: "zh-Hant" });
    failIndexedDb();
    const data = { cards, limits: DEFAULT_LIMITS, settings: DEFAULT_SETTINGS };
    expect(await restoreBackupSignedIn({} as DataClient, "user-1", data)).toEqual({
      ok: false,
      reason: "save-failed",
    });

    expect(await snapshot()).toEqual(before);
    await reload();
    expect(await snapshot()).toEqual(before);
  });
});

// A failed read looks like "no session", which must never pass for "new device".
// The read that fails may be anyone's: any failure turns IndexedDB off for the page.
describe.each([
  ["the session read fails once", async () => failOneRead(KEY_REVIEW_SESSION)],
  [
    "another read has already failed on the page",
    async () => {
      failOneRead(KEY_GRADE_LOG);
      await loadGradeLog();
    },
  ],
])("when %s", (_name, breakRead) => {
  const backup = () => ({
    cards: buildSession(SEED, [], new Date("2026-05-30"), { locale: "zh-Hant" }),
    limits: DEFAULT_LIMITS,
    settings: DEFAULT_SETTINGS,
  });

  it("sign-in shows the error, changes nothing, and Retry offers the choice", async () => {
    const before = await snapshot();
    await breakRead();
    renderWithIntl(<CallbackCompletePage />);
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("button", { name: "Keep local" })).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
    await reload();
    expect(await snapshot()).toEqual(before);
  });

  it("sign-in to an empty account does not take the guest's device for a new one", async () => {
    cloud.rows = [];
    await breakRead();
    renderWithIntl(<CallbackCompletePage />);
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(loadSyncStatus().ownerUserId).toBeNull();

    await userEvent.click(retry);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(loadSyncStatus().lastPushAt).not.toBeNull();
  });

  it("a signed-in restore changes nothing, and a second try keeps this device's cards", async () => {
    const before = await snapshot();
    await breakRead();
    const restore = () => restoreBackupSignedIn({} as DataClient, "user-1", backup());
    expect(await restore()).toEqual({ ok: false, reason: "save-failed" });
    expect(await snapshot()).toEqual(before);

    expect(await restore()).toEqual({ ok: true });
    await reload();
    expect((await snapshot()).cards).toEqual(expect.arrayContaining(before.cards!));
  });

  it("a restore is not misled by a fresh session Practice built meanwhile", async () => {
    const before = await snapshot();
    await breakRead();
    await loadSession();
    const fresh = buildSession(SEED, [], new Date("2026-05-30"), { locale: "ja" });
    await saveSession({ cards: fresh, limits: DEFAULT_LIMITS });

    const result = await restoreBackupSignedIn({} as DataClient, "user-1", backup());
    expect(result).toEqual({ ok: false, reason: "save-failed" });
    await reload();
    expect(await snapshot()).toEqual(before);
  });

  it("a background pull stops, leaving the sync cursors and settings alone", async () => {
    const before = await snapshot();
    await breakRead();
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("error");
    await reload();
    expect(await snapshot()).toEqual(before);
  });
});
