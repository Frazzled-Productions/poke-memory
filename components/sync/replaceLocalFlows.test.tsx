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
import { loadSyncStatus, saveSyncStatus } from "@/lib/sync/persistence";
import { __resetForTests, idbGet } from "@/lib/idb/db";
import { KEY_GRADE_LOG, KEY_REVIEW_SESSION, KEY_SETTINGS } from "@/lib/storage/keys";
import { loadGradeLog } from "@/lib/gradelog/persistence";
import { guardAccountSwitch } from "@/lib/sync/guardAccountSwitch";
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

/** Makes the next `times` IndexedDB reads of `key` fail; every one by default. */
function failReads(key: string, times = Infinity) {
  const real = IDBObjectStore.prototype.get;
  let left = times;
  return vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
    if (k === key && left-- > 0) throw new DOMException("read failed", "UnknownError");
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
  await reload();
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

const backup = () => ({
  cards: buildSession(SEED, [], new Date("2026-05-30"), { locale: "zh-Hant" }),
  limits: DEFAULT_LIMITS,
  settings: DEFAULT_SETTINGS,
});
const restoreBackup = () => restoreBackupSignedIn({} as DataClient, "user-1", backup());

const guestReps = async () =>
  (await loadSession())!.cards.find((c) => c.locale === "ja" && c.state.reps > 0)?.state.reps;

// A failed read looks like "no session", which must never pass for "new device".
describe.each([
  ["one read of the session fails", KEY_REVIEW_SESSION, 1],
  ["the grade log can never be read", KEY_GRADE_LOG, Infinity],
])("when %s", (_name, key, times) => {
  it("sign-in still offers the guest's cards, and Keep cloud works", async () => {
    failReads(key, times);
    await loadGradeLog();
    await keep("cloud");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    await reload();
    expect(loadSettings().maxNewPerDay).toBe(7);
    expect((await loadSession())!.cards.some((c) => c.state.reps === 9)).toBe(true);
  });

  it("sign-in to an empty account pushes the guest's cards", async () => {
    cloud.rows = [];
    failReads(key, times);
    await loadGradeLog();
    renderWithIntl(<CallbackCompletePage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(loadSyncStatus().lastPushAt).not.toBeNull();
  });

  it("a background pull completes and keeps this device's cards", async () => {
    failReads(key, times);
    await loadGradeLog();
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("ok");
    await reload();
    expect(await guestReps()).toBe(2);
    expect(loadSyncStatus().ownerUserId).toBe("user-1");
  });
});

// The page has already read the session, failed, and gone over to localStorage.
describe("when the page fell back before the session became readable", () => {
  beforeEach(async () => {
    const spy = failReads(KEY_REVIEW_SESSION, 1);
    expect(await loadSession()).toBeNull();
    spy.mockRestore();
  });

  it("sign-in shows the error, changes nothing, and Retry offers the choice", async () => {
    renderWithIntl(<CallbackCompletePage />);
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("button", { name: "Keep local" })).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    await reload();
    expect(await guestReps()).toBe(2);
    expect(loadSettings().maxNewPerDay).toBe(22);
    expect(loadSyncStatus().ownerUserId).toBeNull();
  });

  it("a signed-in restore changes nothing, and a second try keeps this device's cards", async () => {
    expect(await restoreBackup()).toEqual({ ok: false, reason: "save-failed" });
    expect(await guestReps()).toBe(2);

    expect(await restoreBackup()).toEqual({ ok: true });
    await reload();
    expect(await guestReps()).toBe(2);
  });

  it("a restore is not misled by a fresh session Practice built meanwhile", async () => {
    const fresh = buildSession(SEED, [], new Date("2026-05-30"), { locale: "ja" });
    await saveSession({ cards: fresh, limits: DEFAULT_LIMITS });

    expect(await restoreBackup()).toEqual({ ok: false, reason: "save-failed" });
    await reload();
    expect(await guestReps()).toBe(2);
  });

  it("a background pull stops, leaving the sync cursors and settings alone", async () => {
    const status = loadSyncStatus();
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("error");
    await reload();
    expect(await guestReps()).toBe(2);
    expect(loadSyncStatus()).toEqual(status);
    expect(loadSettings().maxNewPerDay).toBe(22);
  });
});

// Nothing may trap the player, and nothing may write over a record nobody has read.
describe("when the session record can never be read", () => {
  let broken: ReturnType<typeof failReads>;
  let writes: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    broken = failReads(KEY_REVIEW_SESSION);
    writes = vi.spyOn(IDBObjectStore.prototype, "put");
  });

  const cloudReps = async () => (await loadSession())!.cards.filter((c) => c.state.reps === 9).length;

  /** The record was left alone, and the guest's cards are back once it can be read. */
  async function laterLoadStillHasTheGuestsCards() {
    expect(writes.mock.calls.filter((c: unknown[]) => c[1] === KEY_REVIEW_SESSION)).toEqual([]);
    broken.mockRestore();
    await reload();
    expect(await guestReps()).toBe(2);
  }

  it("sign-in completes with the cloud's cards, on this load and the next", async () => {
    renderWithIntl(<CallbackCompletePage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(await cloudReps()).toBe(1);
    await reload();
    expect(await cloudReps()).toBe(1);
    expect(loadSettings().maxNewPerDay).toBe(7);
    await laterLoadStillHasTheGuestsCards();
  });

  it("sign-in to an empty account completes", async () => {
    cloud.rows = [];
    renderWithIntl(<CallbackCompletePage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    await laterLoadStillHasTheGuestsCards();
  });

  it("a background pull completes on every load, and keeps grades made in between", async () => {
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("ok");
    const session = (await loadSession())!;
    const graded = session.cards.findIndex((c) => c.state.reps === 9);
    session.cards[graded] = {
      ...session.cards[graded],
      state: { ...session.cards[graded].state, reps: 10, lastReview: "2026-05-31" },
    };
    expect(await saveSession(session)).toEqual({ ok: true });

    await reload();
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("ok");
    expect((await loadSession())!.cards.some((c) => c.state.reps === 10)).toBe(true);
    await laterLoadStillHasTheGuestsCards();
  });

  it("Restore from cloud completes", async () => {
    await restoreFromCloud();
    await screen.findByText(/stats updated from cloud/i);
    await reload();
    expect(await cloudReps()).toBe(1);
    expect(loadSettings().maxNewPerDay).toBe(7);
    await laterLoadStillHasTheGuestsCards();
  });

  it("a signed-in backup restore completes", async () => {
    expect(await restoreBackup()).toEqual({ ok: true });
    await reload();
    expect((await loadSession())!.cards.some((c) => c.locale === "zh-Hant")).toBe(true);
    await laterLoadStillHasTheGuestsCards();
  });

  it("a record that becomes readable on a later load syncs on from the guest's cards", async () => {
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("ok");
    broken.mockRestore();
    await reload();
    expect(await pullAndMerge({} as DataClient, "user-1")).toBe("ok");
    await reload();
    expect(await guestReps()).toBe(2);
    expect(await cloudReps()).toBe(1);
  });
});

// #2475: AuthProvider runs the guard before the page sees a second account, so
// Retry and the fallback can only ever find that account's own data.
describe("a second account signs in after failed reads", () => {
  it("and is not offered the first account's cards when one read had failed on the page", async () => {
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "someone-else" });
    const spy = failReads(KEY_REVIEW_SESSION, 1);
    await loadSession();
    expect(await guardAccountSwitch("user-1")).toBe(true);
    spy.mockRestore();
    await reload();

    cloud.rows = [];
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: null });
    renderWithIntl(<CallbackCompletePage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(await loadSession()).toBeNull();
    // Nothing was pushed: the device counts as empty.
    expect(loadSyncStatus().lastPushAt).toBeNull();
  });

  it("and is not signed in here while the first account's record cannot be read", async () => {
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "someone-else" });
    const before = await idbGet(KEY_REVIEW_SESSION);
    const spy = failReads(KEY_REVIEW_SESSION, Infinity);
    await loadSession();
    // It cannot be archived, so it must not be cleared (#2476).
    expect(await guardAccountSwitch("user-1")).toBe(false);
    spy.mockRestore();
    await reload();

    expect(before).not.toBeNull();
    expect(await idbGet(KEY_REVIEW_SESSION)).toBe(before);
    expect(loadSyncStatus().ownerUserId).toBe("someone-else");
  });
});
