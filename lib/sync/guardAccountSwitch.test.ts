/**
 * Unit tests for guardAccountSwitch (#1712).
 *
 * All external I/O (localStorage, idbDelete, archiveUserData, restoreUserData,
 * clearIdbPendingQueue) is mocked so these tests run in the pure node project
 * without a browser or IndexedDB environment.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock userArchive ─────────────────────────────────────────────────────────

const mockArchive = vi.fn((_userId: string): Promise<boolean> => Promise.resolve(true));
const mockRestore = vi.fn((_userId: string): Promise<boolean> => Promise.resolve(true));
const mockHasPendingArchive = vi.fn<(userId: string) => Promise<boolean>>(() => Promise.resolve(false));
const mockRetryArchive = vi.fn<(userId: string) => Promise<boolean>>(() => Promise.resolve(true));
const mockDrop = vi.fn((_userId: string): Promise<void> => Promise.resolve());
const mockClearIdb = vi.fn((): Promise<boolean> => Promise.resolve(true));
const mockClearIdbUserData = vi.fn((): Promise<boolean> => Promise.resolve(true));

vi.mock("@/lib/storage/userArchive", () => ({
  archiveUserData: (...args: [string]) => mockArchive(...args),
  restoreUserData: (...args: [string]) => mockRestore(...args),
  hasPendingArchive: (...args: [string]) => mockHasPendingArchive(...args),
  retryPendingArchiveRestore: (...args: [string]) => mockRetryArchive(...args),
  dropArchive: (...args: [string]) => mockDrop(...args),
  clearIdbPendingQueue: () => mockClearIdb(),
  clearIdbUserData: () => mockClearIdbUserData(),
}));

// ─── Mock localStorage (set up before the module imports so the guard can
//     write to it synchronously) ────────────────────────────────────────────

function makeMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    get length() { return store.size; },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    clear: () => { store.clear(); },
    _store: store,
  };
}

let storage: ReturnType<typeof makeMockStorage>;

// ─── Imports (after mocks are in place) ──────────────────────────────────────

import { guardAccountSwitch } from "./guardAccountSwitch";
import { loadSyncStatus, saveSyncStatus, type SyncStatus } from "./persistence";
import {
  KEY_SETTINGS,
  KEY_SETTINGS_LAST_PUSHED,
  KEY_SYNC_STATUS,
  KEY_STREAK,
} from "@/lib/storage/keys";

const ZERO_STATUS: SyncStatus = {
  lastPushAt: null,
  lastPushFailed: false,
  lastPushAttemptAt: null,
  failedCardCount: null,
  lastPullAt: null,
  lastSettingsPullAt: null,
  lastSeenResetAt: null,
  structuralSyncError: null,
  ownerUserId: null,
};

// ─── Setup ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  storage = makeMockStorage();
  vi.stubGlobal("window", { localStorage: storage, dispatchEvent: vi.fn() });
  vi.stubGlobal("localStorage", storage);

  mockArchive.mockClear();
  mockRestore.mockClear();
  mockHasPendingArchive.mockReset().mockResolvedValue(false);
  mockRetryArchive.mockClear();
  mockClearIdb.mockClear();
  mockClearIdbUserData.mockClear();
});

// ─── Guest (null owner) path ──────────────────────────────────────────────────

describe("guest path (ownerUserId === null)", () => {
  it("clears any orphaned IDB pending-grade queue without archiving, restoring, or clearing session data (#2373)", async () => {
    // SyncStatus with ownerUserId === null (guest / never signed in / post-delete).
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: null });

    expect(await guardAccountSwitch("user-A")).toBe(true);

    expect(mockArchive).not.toHaveBeenCalled();
    expect(mockRestore).not.toHaveBeenCalled();
    expect(mockRetryArchive).not.toHaveBeenCalled();
    expect(mockClearIdb).toHaveBeenCalledTimes(1);
    expect(mockClearIdbUserData).not.toHaveBeenCalled();
  });

  it("refuses sign-in and leaves owner unset when clearing an orphaned IDB queue fails (#2373)", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: null });
    mockClearIdb.mockResolvedValueOnce(false);

    expect(await guardAccountSwitch("user-A")).toBe(false);
    expect(loadSyncStatus().ownerUserId).toBeNull();
  });

  it("records the owner at once, with the guest's progress still to be claimed", async () => {
    await guardAccountSwitch("user-A");
    expect(loadSyncStatus()).toMatchObject({ ownerUserId: "user-A", claimPending: true });
  });

  it("leaves the guest's data untouched", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: null });
    storage.setItem(KEY_STREAK, JSON.stringify(["2026-06-01"]));
    storage.setItem(KEY_SETTINGS, JSON.stringify({ timezone: "Europe/London" }));

    await guardAccountSwitch("user-A");

    // Local data must be unchanged.
    expect(storage.getItem(KEY_STREAK)).not.toBeNull();
    expect(storage.getItem(KEY_SETTINGS)).not.toBeNull();
  });
});

// ─── Same user path ───────────────────────────────────────────────────────────

describe("same-user path (ownerUserId === incomingUserId)", () => {
  it("is a no-op without lock or retry when no pending archive hint exists", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    await guardAccountSwitch("user-A");

    expect(mockArchive).not.toHaveBeenCalled();
    expect(mockRestore).not.toHaveBeenCalled();
    expect(mockHasPendingArchive).toHaveBeenCalledWith("user-A");
    expect(mockRetryArchive).not.toHaveBeenCalled();
    expect(mockClearIdb).not.toHaveBeenCalled();
    expect(mockClearIdbUserData).not.toHaveBeenCalled();
  });

  it("retries a pending archive inside the switch guard when pending", async () => {
    mockHasPendingArchive.mockResolvedValue(true);
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    await guardAccountSwitch("user-A");

    expect(mockRetryArchive).toHaveBeenCalledOnce();
    expect(mockRetryArchive).toHaveBeenCalledWith("user-A");
    expect(mockArchive).not.toHaveBeenCalled();
  });

  it("leaves SyncStatus.ownerUserId unchanged", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A", lastPullAt: "2026-05-01T10:00:00.000Z" });

    await guardAccountSwitch("user-A");

    const after = loadSyncStatus();
    expect(after.ownerUserId).toBe("user-A");
    expect(after.lastPullAt).toBe("2026-05-01T10:00:00.000Z");
  });

  it("rechecks ownership after hasPendingArchive resolves when another tab switched accounts mid-probe (#2479)", async () => {
    let resolveProbe!: (pending: boolean) => void;
    mockHasPendingArchive.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveProbe = resolve;
      }),
    );
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    const guardPromise = guardAccountSwitch("user-A");
    // While hasPendingArchive("user-A") is awaiting, another tab switches the device to user-B.
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-B" });
    resolveProbe(false);

    expect(await guardPromise).toBe(true);
    // Must NOT have taken the fast-path return true on user-B's device: must run switchTo("user-A").
    expect(mockArchive).toHaveBeenCalledWith("user-B");
    expect(mockClearIdb).toHaveBeenCalledOnce();
    expect(mockClearIdbUserData).toHaveBeenCalledOnce();
    expect(mockRestore).toHaveBeenCalledWith("user-A");
    expect(loadSyncStatus().ownerUserId).toBe("user-A");
  });

  it("treats a thrown hasPendingArchive probe as unknown/pending and retries restore (#2479)", async () => {
    mockHasPendingArchive.mockRejectedValueOnce(new Error("IDB lookup exploded"));
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    expect(await guardAccountSwitch("user-A")).toBe(true);

    expect(mockRetryArchive).toHaveBeenCalledOnce();
    expect(mockRetryArchive).toHaveBeenCalledWith("user-A");
  });
});

// ─── Different user (switch) path ────────────────────────────────────────────

describe("switch path (ownerUserId !== incomingUserId)", () => {
  it("calls archive(outgoing), clearIdb, clearIdbUserData, restore(incoming) in order", async () => {
    const callOrder: string[] = [];
    mockDrop.mockImplementationOnce(async () => { callOrder.push("drop"); });
    mockArchive.mockImplementation(async () => { callOrder.push("archive"); return true; });
    mockClearIdb.mockImplementation(async () => { callOrder.push("clearIdb"); return true; });
    mockClearIdbUserData.mockImplementation(async () => { callOrder.push("clearIdbUserData"); return true; });
    mockRestore.mockImplementation(async () => { callOrder.push("restore"); return true; });

    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    await guardAccountSwitch("user-B");

    // clearIdbUserData must run AFTER archive (snapshot already taken) and
    // BEFORE restore (a restored archive must not be wiped) - #1850. The archive goes
    // last, once no cut-off switch can need it.
    expect(callOrder).toEqual(["archive", "clearIdb", "clearIdbUserData", "restore", "drop"]);
  });

  it("deletes the IDB review session and grade log on a switch (#1850)", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    await guardAccountSwitch("user-B");

    expect(mockClearIdbUserData).toHaveBeenCalled();
  });

  it("archives the outgoing user (user-A) and restores the incoming user (user-B)", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    await guardAccountSwitch("user-B");

    expect(mockArchive).toHaveBeenCalledWith("user-A");
    expect(mockRestore).toHaveBeenCalledWith("user-B");
  });

  it("wipes per-user LS keys including settings:* after archiving", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });
    storage.setItem(KEY_STREAK, JSON.stringify(["2026-06-01"]));
    storage.setItem(KEY_SETTINGS, JSON.stringify({ timezone: "Europe/London" }));
    storage.setItem(KEY_SETTINGS_LAST_PUSHED, JSON.stringify({ version: 1 }));

    // restoreUserData is a no-op (mock returns void without writing anything)
    await guardAccountSwitch("user-B");

    // Per-user data cleared.
    expect(storage.getItem(KEY_STREAK)).toBeNull();
    expect(storage.getItem(KEY_SETTINGS)).toBeNull();
    expect(storage.getItem(KEY_SETTINGS_LAST_PUSHED)).toBeNull();
  });

  it("wipes the per-tab held-grade copies of the outgoing user (#2052)", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });
    storage.setItem("poke-memory:held-grade:v1:tab-1", JSON.stringify({ userId: "user-A" }));
    storage.setItem("poke-memory:held-grade:v1:tab-2", JSON.stringify({ userId: "user-A" }));

    await guardAccountSwitch("user-B");

    expect(storage.getItem("poke-memory:held-grade:v1:tab-1")).toBeNull();
    expect(storage.getItem("poke-memory:held-grade:v1:tab-2")).toBeNull();
  });

  it("writes a fresh SyncStatus with incomingUserId and null cursors when no archive was present", async () => {
    // restoreUserData mock does nothing - simulates no archive for user-B.
    saveSyncStatus({
      ...ZERO_STATUS,
      ownerUserId: "user-A",
      lastPullAt: "2026-05-01T10:00:00.000Z",
      lastSettingsPullAt: "2026-05-01T09:00:00.000Z",
    });

    await guardAccountSwitch("user-B");

    const after = loadSyncStatus();
    expect(after.ownerUserId).toBe("user-B");
    expect(after.lastPullAt).toBeNull();
    expect(after.lastSettingsPullAt).toBeNull();
    expect(after.lastSeenResetAt).toBeNull();
    expect(after.lastPushFailed).toBe(false);
    expect(after.structuralSyncError).toBeNull();
  });

  it("keeps archived SyncStatus cursors when restoreUserData populated them", async () => {
    // Simulate restoreUserData writing an archived SyncStatus for user-B.
    const archivedStatus: SyncStatus = {
      ...ZERO_STATUS,
      ownerUserId: "user-B",
      lastPullAt: "2026-04-15T08:00:00.000Z",
      lastSettingsPullAt: "2026-04-15T07:00:00.000Z",
    };
    mockRestore.mockImplementation(async () => {
      // Write the archived status as if restoreUserData had restored it.
      saveSyncStatus(archivedStatus);
      return true;
    });

    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });

    await guardAccountSwitch("user-B");

    const after = loadSyncStatus();
    expect(after.ownerUserId).toBe("user-B");
    // Cursors from the archive should be preserved.
    expect(after.lastPullAt).toBe("2026-04-15T08:00:00.000Z");
    expect(after.lastSettingsPullAt).toBe("2026-04-15T07:00:00.000Z");
  });

  it("keeps the incoming user's archive when it was not restored", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });
    mockDrop.mockClear();
    mockRestore.mockResolvedValueOnce(false);
    expect(await guardAccountSwitch("user-B")).toBe(true);
    expect(mockDrop).not.toHaveBeenCalled();
  });

  it("preserves device-level keys (superuser) across a switch", async () => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });
    storage.setItem("poke-memory:superuser", "true");
    storage.setItem("poke-memory:superuser:flags:v1", JSON.stringify({ pretendAllMastered: true }));
    storage.setItem("poke-memory:last-seen-version:v1", "0.10.35");
    storage.setItem("poke-memory:pokedex-sort:v1", "alphabetical");

    await guardAccountSwitch("user-B");

    expect(storage.getItem("poke-memory:superuser")).toBe("true");
    expect(storage.getItem("poke-memory:superuser:flags:v1")).not.toBeNull();
    expect(storage.getItem("poke-memory:last-seen-version:v1")).toBe("0.10.35");
    expect(storage.getItem("poke-memory:pokedex-sort:v1")).toBe("alphabetical");
  });

  it("clears the sync-status key (it is a per-user key)", async () => {
    // Ensure restoreUserData is a no-op for this test (no archive for user-B).
    mockRestore.mockResolvedValueOnce(true);

    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A", lastPullAt: "2026-05-01T10:00:00.000Z" });

    await guardAccountSwitch("user-B");

    // After the wipe + fresh status write, the ownerUserId must be user-B
    // and old cursors gone (no archive restored).
    const after = loadSyncStatus();
    expect(after.ownerUserId).toBe("user-B");
    expect(after.lastPullAt).toBeNull();
  });
});

describe("when the outgoing user's cards cannot be archived or deleted", () => {
  it.each([
    ["the archive", () => mockArchive.mockResolvedValueOnce(false)],
    ["an archive that throws", () => mockArchive.mockRejectedValueOnce(new Error("no"))],
    ["the pending queue", () => mockClearIdb.mockResolvedValueOnce(false)],
    ["the session and grade log", () => mockClearIdbUserData.mockResolvedValueOnce(false)],
  ])("refuses the switch at %s: nothing wiped, nothing restored, same owner", async (_name, refuse) => {
    saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });
    storage.setItem(KEY_STREAK, "[]");
    refuse();
    expect(await guardAccountSwitch("user-B")).toBe(false);
    expect(mockRestore).not.toHaveBeenCalled();
    expect(storage.getItem(KEY_STREAK)).toBe("[]");
    expect(loadSyncStatus().ownerUserId).toBe("user-A");
  });
});

describe("account switch with real archiveUserData and IndexedDB (#2481)", () => {
  it.each([
    ["stored undefined", undefined],
    ["non-string object", { corrupt: true }],
  ] as const)(
    "returns false, keeps ownership unchanged, and deletes nothing when IDB holds %s",
    async (_label, corruptValue) => {
      vi.resetModules();
      vi.doUnmock("@/lib/storage/userArchive");

      const realStorage = makeMockStorage();
      vi.stubGlobal("localStorage", realStorage);
      vi.stubGlobal("window", {
        localStorage: realStorage,
        indexedDB: globalThis.indexedDB,
        dispatchEvent: vi.fn(),
      });

      const idbDb = await import("@/lib/idb/db");
      const { KEY_REVIEW_SESSION, KEY_GRADE_LOG, userArchiveKey } = await import("@/lib/storage/keys");
      const syncPersistence = await import("./persistence");
      const realGuard = await import("./guardAccountSwitch");

      await idbDb.__resetForTests();
      const db = await idbDb.openAppDb();
      await db.clear(idbDb.STORE_KV);
      await db.put(idbDb.STORE_KV, corruptValue, KEY_REVIEW_SESSION);
      await db.put(idbDb.STORE_KV, '[{"grade":4}]', KEY_GRADE_LOG);

      syncPersistence.saveSyncStatus({ ...ZERO_STATUS, ownerUserId: "user-A" });
      realStorage.setItem(KEY_STREAK, '["2026-05-01"]');

      const deleteSpy = vi.spyOn(IDBObjectStore.prototype, "delete");
      const removeSpy = vi.spyOn(realStorage, "removeItem");

      expect(await realGuard.guardAccountSwitch("user-B")).toBe(false);

      expect(syncPersistence.loadSyncStatus().ownerUserId).toBe("user-A");
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(
        removeSpy.mock.calls.some(([key]) => key === KEY_STREAK || key === KEY_SYNC_STATUS),
      ).toBe(false);
      expect(realStorage.getItem(KEY_STREAK)).toBe('["2026-05-01"]');
      expect(realStorage.getItem(userArchiveKey("user-A"))).toBeNull();
      expect(await db.count(idbDb.STORE_KV, KEY_REVIEW_SESSION)).toBe(1);
      expect(await db.get(idbDb.STORE_KV, KEY_REVIEW_SESSION)).toEqual(corruptValue);
      expect(await db.get(idbDb.STORE_KV, KEY_GRADE_LOG)).toBe('[{"grade":4}]');

      deleteSpy.mockRestore();
      removeSpy.mockRestore();
      await idbDb.__resetForTests();
    },
  );
});
