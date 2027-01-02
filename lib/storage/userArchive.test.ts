/**
 * Unit tests for lib/storage/userArchive.ts (#1712).
 *
 * Exercises archiveUserData, restoreUserData, and clearIdbPendingQueue with
 * mocked IDB (idbTryGet/idbSet/idbTryDelete) and a fake localStorage.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock IDB (async, called inside archiveUserData / restoreUserData) ────────

const mockIdbGet = vi.fn((_key: string): Promise<string | null> => Promise.resolve(null));
const mockIdbSet = vi.fn((_key: string, _val: string): Promise<boolean> => Promise.resolve(true));
const mockIdbDelete = vi.fn((_keys: readonly string[]): Promise<boolean> => Promise.resolve(true));

const mockIdbStatus = vi.fn(
  (): { status: "corrupt" | "failed" | "unavailable" } | undefined => undefined,
);

vi.mock("@/lib/idb/db", () => ({
  idbTryGet: async (key: string) => mockIdbStatus() ?? { status: "ok", value: await mockIdbGet(key) },
  idbTryPut: (key: string, val: string) => mockIdbSet(key, val),
  idbTryDelete: (keys: readonly string[]) => mockIdbDelete(keys),
  idbTryUpdate: async <T>(
    key: string,
    compute: (
      cur: string | null,
    ) =>
      | { action: "put"; value: string; result: T }
      | { action: "delete"; result: T }
      | { action: "keep"; result: T }
      | { action: "abort"; result: T },
  ) => {
    const status = mockIdbStatus();
    if (status) return status;
    const outcome = compute(await mockIdbGet(key));
    if (outcome.action === "abort") return { status: "aborted", result: outcome.result };
    if (outcome.action === "keep") return { status: "ok", result: outcome.result };
    if (outcome.action === "delete") {
      const ok = await mockIdbDelete([key]);
      return ok ? { status: "ok", result: outcome.result } : { status: "failed" };
    }
    const ok = await mockIdbSet(key, outcome.value);
    return ok ? { status: "ok", result: outcome.result } : { status: "failed" };
  },
}));

// ─── Fake localStorage ────────────────────────────────────────────────────────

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

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import {
  archiveUserData,
  dropArchive,
  restoreUserData,
  clearIdbPendingQueue,
  clearIdbUserData,
} from "./userArchive";
import {
  KEY_STREAK,
  KEY_SYNC_STATUS,
  KEY_SETTINGS,
  KEY_SETTINGS_LAST_PUSHED,
  KEY_DAILY_SUMMARY,
  KEY_HAS_MASTERED,
  KEY_GRADE_LOG,
  KEY_REVIEW_SESSION,
  KEY_PENDING_GRADE_QUEUE,
  KEY_HELD_GRADE_PREFIX,
  userArchiveKey,
} from "./keys";

const MT_PREFIX = "poke-memory:mt-banner-dismissed";
const USER_A = "user-aaa-111";
const USER_B = "user-bbb-222";

// ─── Setup ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  storage = makeMockStorage();
  vi.stubGlobal("window", { localStorage: storage, dispatchEvent: vi.fn() });
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("StorageEvent", class {
    key: string | null;
    constructor(_: string, init: { key?: string } = {}) { this.key = init.key ?? null; }
  });
  mockIdbGet.mockClear();
  mockIdbSet.mockClear();
  mockIdbDelete.mockClear();
  // Default: IDB has no data.
  mockIdbGet.mockResolvedValue(null);
  mockIdbSet.mockResolvedValue(true);
  mockIdbDelete.mockResolvedValue(true);
});

// ─── archiveUserData ──────────────────────────────────────────────────────────

describe("archiveUserData", () => {
  it("is a no-op when window is undefined (SSR)", async () => {
    vi.unstubAllGlobals();
    await expect(archiveUserData(USER_A)).resolves.toBe(false);
  });

  it("writes a blob under the user-archive key when LS has data", async () => {
    storage.setItem(KEY_STREAK, JSON.stringify(["2026-05-20"]));
    storage.setItem(KEY_SETTINGS, JSON.stringify({ timezone: "Europe/London" }));
    storage.setItem(KEY_SYNC_STATUS, JSON.stringify({ ownerUserId: USER_A }));

    await archiveUserData(USER_A);

    const archiveRaw = storage.getItem(userArchiveKey(USER_A));
    expect(archiveRaw, "archive blob must be written").not.toBeNull();

    const blob = JSON.parse(archiveRaw!) as { v: number; ls: Record<string, string>; idb: Record<string, string> };
    expect(blob.v).toBe(1);
    expect(blob.ls[KEY_STREAK]).toBe(JSON.stringify(["2026-05-20"]));
    expect(blob.ls[KEY_SETTINGS]).toBe(JSON.stringify({ timezone: "Europe/London" }));
    expect(blob.ls[KEY_SYNC_STATUS]).toBe(JSON.stringify({ ownerUserId: USER_A }));
  });

  it("does not include keys absent from LS", async () => {
    // Only write streak - daily-summary, etc. absent.
    storage.setItem(KEY_STREAK, "[]");

    await archiveUserData(USER_A);

    const blob = JSON.parse(storage.getItem(userArchiveKey(USER_A))!) as { ls: Record<string, string> };
    expect(blob.ls[KEY_DAILY_SUMMARY]).toBeUndefined();
    expect(blob.ls[KEY_HAS_MASTERED]).toBeUndefined();
  });

  it("includes mt-banner-dismissed keys scanned by prefix", async () => {
    storage.setItem(`${MT_PREFIX}:ja`, "true");
    storage.setItem(`${MT_PREFIX}:zh-Hans`, "true");

    await archiveUserData(USER_A);

    const blob = JSON.parse(storage.getItem(userArchiveKey(USER_A))!) as { ls: Record<string, string> };
    expect(blob.ls[`${MT_PREFIX}:ja`]).toBe("true");
    expect(blob.ls[`${MT_PREFIX}:zh-Hans`]).toBe("true");
  });

  it("includes the per-tab held-grade copies scanned by prefix (#2052)", async () => {
    storage.setItem(`${KEY_HELD_GRADE_PREFIX}tab-1`, '{"userId":"a"}');
    storage.setItem(`${KEY_HELD_GRADE_PREFIX}tab-2`, '{"userId":"a"}');

    await archiveUserData(USER_A);

    const blob = JSON.parse(storage.getItem(userArchiveKey(USER_A))!) as { ls: Record<string, string> };
    expect(blob.ls[`${KEY_HELD_GRADE_PREFIX}tab-1`]).toBe('{"userId":"a"}');
    expect(blob.ls[`${KEY_HELD_GRADE_PREFIX}tab-2`]).toBe('{"userId":"a"}');
  });

  it("snapshots IDB keys that are present", async () => {
    mockIdbGet.mockImplementation(async (key: string) => {
      if (key === KEY_REVIEW_SESSION) return '{"cards":[]}';
      if (key === KEY_GRADE_LOG) return '[]';
      return null;
    });

    await archiveUserData(USER_A);

    const blob = JSON.parse(storage.getItem(userArchiveKey(USER_A))!) as { idb: Record<string, string> };
    expect(blob.idb[KEY_REVIEW_SESSION]).toBe('{"cards":[]}');
    expect(blob.idb[KEY_GRADE_LOG]).toBe('[]');
    // Absent IDB key must not appear.
    expect(blob.idb[KEY_PENDING_GRADE_QUEUE]).toBeUndefined();
  });

  it("does not include IDB keys that are absent (null)", async () => {
    mockIdbGet.mockResolvedValue(null);

    await archiveUserData(USER_A);

    const blob = JSON.parse(storage.getItem(userArchiveKey(USER_A))!) as { idb: Record<string, string> };
    expect(Object.keys(blob.idb)).toHaveLength(0);
  });

  it("refuses to create an incomplete archive when idbTryGet reports corrupt (#2481)", async () => {
    storage.setItem(KEY_STREAK, "[]");
    mockIdbStatus.mockReturnValueOnce({ status: "corrupt" });

    await expect(archiveUserData(USER_A)).resolves.toBe(false);
    expect(storage.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(mockIdbSet).not.toHaveBeenCalled();
  });

  it("goes to IndexedDB on a quota error, and says so when that fails too (#2208, #2214)", async () => {
    storage.setItem(KEY_STREAK, "[]");
    storage.setItem = (_key: string, _val: string) => { throw new Error("QuotaExceededError"); };

    await expect(archiveUserData(USER_A)).resolves.toBe(true);
    expect(mockIdbSet).toHaveBeenCalledWith(userArchiveKey(USER_A), expect.stringContaining(KEY_STREAK));
    mockIdbSet.mockResolvedValueOnce(false);
    await expect(archiveUserData(USER_A)).resolves.toBe(false);
  });
});

// ─── restoreUserData ──────────────────────────────────────────────────────────

describe("restoreUserData", () => {
  it("is a no-op when window is undefined (SSR)", async () => {
    vi.unstubAllGlobals();
    await expect(restoreUserData(USER_B)).resolves.toBe(false);
  });

  it("is a no-op when no archive exists for the user", async () => {
    const before = storage.length;
    expect(await restoreUserData(USER_B)).toBe(false);
    expect(storage.length).toBe(before);
  });

  it.each(["failed", "unavailable"] as const)("does not report an archive restored when its read is %s", async (status) => {
    mockIdbStatus.mockReturnValueOnce({ status });
    expect(await restoreUserData(USER_B)).toBe(false);
  });

  it("restores LS keys from the archive blob", async () => {
    // Write an archive manually.
    const blob = {
      v: 1,
      ls: {
        [KEY_STREAK]: JSON.stringify(["2026-05-20"]),
        [KEY_SETTINGS]: JSON.stringify({ timezone: "Asia/Tokyo" }),
        [KEY_SETTINGS_LAST_PUSHED]: JSON.stringify({}),
      },
      idb: {},
    };
    storage.setItem(userArchiveKey(USER_B), JSON.stringify(blob));

    await restoreUserData(USER_B);

    expect(storage.getItem(KEY_STREAK)).toBe(JSON.stringify(["2026-05-20"]));
    expect(storage.getItem(KEY_SETTINGS)).toBe(JSON.stringify({ timezone: "Asia/Tokyo" }));
  });

  it("restores IDB keys from the archive blob", async () => {
    const blob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: '{"cards":[{"id":1}]}',
        [KEY_GRADE_LOG]: '[{"grade":4}]',
      },
    };
    storage.setItem(userArchiveKey(USER_B), JSON.stringify(blob));

    await restoreUserData(USER_B);

    expect(mockIdbSet).toHaveBeenCalledWith(KEY_REVIEW_SESSION, '{"cards":[{"id":1}]}');
    expect(mockIdbSet).toHaveBeenCalledWith(KEY_GRADE_LOG, '[{"grade":4}]');
  });

  it("leaves the archive for dropArchive to remove", async () => {
    const blob = { v: 1, ls: { [KEY_STREAK]: "[]" }, idb: {} };
    const blobJson = JSON.stringify(blob);
    storage.setItem(KEY_SYNC_STATUS, JSON.stringify({ ownerUserId: USER_B }));
    storage.setItem(userArchiveKey(USER_B), blobJson);
    mockIdbGet.mockResolvedValueOnce(blobJson);

    // Kept until the switch is over: a cut-off one restores it again.
    expect(await restoreUserData(USER_B)).toBe(true);
    expect(storage.getItem(userArchiveKey(USER_B))).not.toBeNull();

    await dropArchive(USER_B);
    expect(storage.getItem(userArchiveKey(USER_B))).toBeNull();
    expect(mockIdbDelete).toHaveBeenCalledWith([userArchiveKey(USER_B)]);
  });

  it("says so when a key does not fit (#2208)", async () => {
    const blob = { v: 1, ls: { [KEY_STREAK]: "[]", [KEY_SETTINGS]: "{}" }, idb: {} };
    storage.setItem(userArchiveKey(USER_B), JSON.stringify(blob));
    const set = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === KEY_STREAK) throw new Error("QuotaExceededError");
      set(key, value);
    };

    expect(await restoreUserData(USER_B)).toBe(false);

    expect(storage.getItem(KEY_SETTINGS)).toBe("{}");
  });

  it("dispatches StorageEvents for KEY_REVIEW_SESSION and KEY_GRADE_LOG after restore", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { localStorage: storage, dispatchEvent });

    const blob = { v: 1, ls: { [KEY_STREAK]: "[]" }, idb: {} };
    storage.setItem(userArchiveKey(USER_B), JSON.stringify(blob));

    await restoreUserData(USER_B);

    const keys = dispatchEvent.mock.calls.map((c) => (c[0] as { key: string | null }).key);
    expect(keys).toContain(KEY_REVIEW_SESSION);
    expect(keys).toContain(KEY_GRADE_LOG);
  });

  it("ignores a malformed archive blob (non-fatal)", async () => {
    storage.setItem(userArchiveKey(USER_B), "not-valid-json");
    await expect(restoreUserData(USER_B)).resolves.toBe(false);
  });

  it("ignores an archive blob with wrong version tag", async () => {
    const blob = { v: 99, ls: { [KEY_STREAK]: "[]" }, idb: {} };
    storage.setItem(userArchiveKey(USER_B), JSON.stringify(blob));
    const before = storage.getItem(KEY_STREAK);
    await restoreUserData(USER_B);
    expect(storage.getItem(KEY_STREAK)).toBe(before); // unchanged
  });
});

// ─── clearIdbPendingQueue ─────────────────────────────────────────────────────

describe("clearIdbPendingQueue", () => {
  it("deletes the pending-grade-queue key", async () => {
    await clearIdbPendingQueue();
    expect(mockIdbDelete).toHaveBeenCalledWith([KEY_PENDING_GRADE_QUEUE]);
  });
});

// ─── clearIdbUserData (#1850) ─────────────────────────────────────────────────

describe("clearIdbUserData", () => {
  it("deletes exactly the IDB review-session and grade-log keys", async () => {
    await clearIdbUserData();

    expect(mockIdbDelete).toHaveBeenCalledExactlyOnceWith([KEY_REVIEW_SESSION, KEY_GRADE_LOG]);
  });

  it("does not touch the pending-grade queue or the migration flag", async () => {
    await clearIdbUserData();

    const deletedKeys = mockIdbDelete.mock.calls.flatMap((c) => c[0]);
    expect(deletedKeys).not.toContain(KEY_PENDING_GRADE_QUEUE);
    // The migration flag is device-level and must survive a user switch
    // (see the clearIdbUserData doc comment).
    expect(deletedKeys).not.toContain("migration_done_v1");
  });

  it("dispatches a synthetic StorageEvent keyed to KEY_GRADE_LOG unconditionally (#1978)", async () => {
    await clearIdbUserData();

    const dispatched = (window.dispatchEvent as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => c[0] as StorageEvent,
    );
    const gradeLogEvent = dispatched.find((e) => e.key === KEY_GRADE_LOG);
    expect(gradeLogEvent).toBeDefined();
  });
});
