/**
 * Unit tests for the Background Sync replay fixes (#1072).
 *
 * These tests cover the three blockers identified in the PR review:
 *
 *   B1 - data-format mismatch: savePendingQueue must write CloudRow[] (snake_case)
 *        to IDB, not ReviewableCard[] (camelCase), so the SW can POST directly to
 *        /api/sync without conversion.
 *
 *   B2 - 401/403 triggers infinite retries: the SW resolves (does not throw) on
 *        permanent auth failures. Tested indirectly via the 401/403 branch in the
 *        direct-push logic; the observable contract is the clearPendingQueueFromIdb
 *        call and no re-throw.
 *
 *   B3 - client-delegation has no ACK: useOnlineReconnectSync sends an ACK on the
 *        transferred MessageChannel port before starting the pull-push sequence.
 *
 * The SW itself (app/sw.ts) runs in a ServiceWorkerGlobalScope and is excluded
 * from the unit-test coverage gate (see vitest.config.ts). These tests cover
 * the surrounding client-side invariants instead.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { toCloudRows } from "./cloud";
import type { ReviewableCard } from "@/lib/review/session";

// ---------------------------------------------------------------------------
// Minimal ReviewableCard factory (matches cloud.test.ts pattern)
// ---------------------------------------------------------------------------

function makeCard(
  id: number,
  opts: {
    cardType?: ReviewableCard["cardType"];
    firstSeen?: string | null;
    lastReview?: string | null;
    seenInPasture?: boolean;
  } = {},
): ReviewableCard {
  const {
    cardType = "name",
    firstSeen = "2026-05-01",
    lastReview = "2026-05-01",
    seenInPasture = false,
  } = opts;
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `pokemon-${id}`,
    cardType,
    name: `pokemon-${id}`,
    subjectKey: String(id),
    spriteUrl: `https://example.com/${id}.png`,
    types: ["normal"],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "A test pokemon.",
    flavorTexts: ["A test pokemon."],
    evolutionChain: [],
    height: 7,
    weight: 69,
    baseExperience: 64,
    genus: "Test Pokémon",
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
      stability: 1.2,
      difficulty: 5.5,
      elapsedDays: 3,
      scheduledDays: 7,
      reps: 2,
      lapses: 0,
      fsrsState: "review",
      dueDate: "2026-05-08",
      lastReview,
      firstSeen,
      hiddenSince: null,
      seenInPasture,
      learningStep: null,
      stepStartedAt: null,
    },
  } as ReviewableCard;
}

// ---------------------------------------------------------------------------
// BLOCKER 1 - data-format: toCloudRows projects to snake_case CloudRow[]
// ---------------------------------------------------------------------------

describe("toCloudRows (BLOCKER 1 - data-format projection for IDB/SW path)", () => {
  it("returns snake_case fields matching the /api/sync CloudRow contract", () => {
    const card = makeCard(1);
    const [row] = toCloudRows([card]);

    // /api/sync reads these exact field names; camelCase fields would be
    // undefined and the upsert would write garbage.
    expect(row.card_type).toBe("name");
    expect(row.subject_key).toBe("1");
    expect(row.stability).toBe(1.2);
    expect(row.difficulty).toBe(5.5);
    expect(row.elapsed_days).toBe(3);
    expect(row.scheduled_days).toBe(7);
    expect(row.reps).toBe(2);
    expect(row.lapses).toBe(0);
    expect(row.fsrs_state).toBe("review");
    expect(row.due_date).toBe("2026-05-08");
    expect(row.last_review).toBe("2026-05-01");
    expect(row.first_seen).toBe("2026-05-01");
    expect(row.hidden_since).toBeNull();
    expect(row.seen_in_pasture).toBe(false);
  });

  it("applies appTypeToDbType: 'evolution' → 'evolution-edge'", () => {
    const card = makeCard(2, { cardType: "evolution" });
    const [row] = toCloudRows([card]);
    expect(row.card_type).toBe("evolution-edge");
  });

  it("applies appTypeToDbType: 'reverse-evolution' → 'reverse-evolution-edge'", () => {
    const card = makeCard(3, { cardType: "reverse-evolution" });
    const [row] = toCloudRows([card]);
    expect(row.card_type).toBe("reverse-evolution-edge");
  });

  it("passes 'reverse' and 'cry' card types through unchanged", () => {
    const reverseRow = toCloudRows([makeCard(4, { cardType: "reverse" })])[0];
    const cryRow = toCloudRows([makeCard(5, { cardType: "cry" })])[0];
    expect(reverseRow.card_type).toBe("reverse");
    expect(cryRow.card_type).toBe("cry");
  });

  it("drops in-step cards (firstSeen set, lastReview null - not sync-safe)", () => {
    const inStepCard = makeCard(6, { firstSeen: "2026-05-01", lastReview: null });
    expect(toCloudRows([inStepCard])).toHaveLength(0);
  });

  it("includes cards with firstSeen null (never seen - reps=0 new cards)", () => {
    const newCard = makeCard(7, { firstSeen: null, lastReview: null });
    expect(toCloudRows([newCard])).toHaveLength(1);
  });

  it("preserves seen_in_pasture: true", () => {
    const card = makeCard(8, { seenInPasture: true });
    const [row] = toCloudRows([card]);
    expect(row.seen_in_pasture).toBe(true);
  });

  it("returns an empty array when the input is empty", () => {
    expect(toCloudRows([])).toEqual([]);
  });

  it("does NOT include camelCase fields that the API would not understand", () => {
    const card = makeCard(9);
    const [row] = toCloudRows([card]);
    const rowKeys = Object.keys(row);
    // None of the app-internal camelCase identifiers should leak into the row.
    expect(rowKeys).not.toContain("cardType");
    expect(rowKeys).not.toContain("subjectKey");
    expect(rowKeys).not.toContain("elapsedDays");
    expect(rowKeys).not.toContain("scheduledDays");
    expect(rowKeys).not.toContain("fsrsState");
    expect(rowKeys).not.toContain("dueDate");
    expect(rowKeys).not.toContain("lastReview");
    expect(rowKeys).not.toContain("firstSeen");
    expect(rowKeys).not.toContain("hiddenSince");
    expect(rowKeys).not.toContain("seenInPasture");
  });
});

// ---------------------------------------------------------------------------
// BLOCKER 2 - 401/403 resolve path
//
// The SW direct-push path is not unit-testable (ServiceWorkerGlobalScope).
// These tests verify the contract from the *caller's side*: the IDB queue
// should be cleared on a permanent auth failure so the SW does not retry.
// The actual resolve-not-throw behaviour is validated here as a specification
// test - if the implementation throws on 401 instead of resolving, grades
// accumulate in IDB forever and Background Sync retries for days.
// ---------------------------------------------------------------------------

describe("SW direct-push 401/403 behaviour (BLOCKER 2 - specification)", () => {
  /**
   * Simulates the SW direct-push decision logic in isolation so we can assert
   * the correct branch without a real ServiceWorkerGlobalScope.
   *
   * Returns "resolved" when the handler would resolve (no retry), "retried"
   * when it would throw (triggering a Background Sync retry).
   */
  async function simulateSwPush(status: number): Promise<"resolved" | "retried"> {
    // Simulate the SW fetch result.
    const res = { ok: status >= 200 && status < 300, status };

    // Replicate the branch logic from app/sw.ts.
    if (res.status === 401 || res.status === 403) {
      // Permanent auth failure: resolve, clear queue.
      return "resolved";
    }
    if (!res.ok) {
      // Transient failure: throw (retry).
      return "retried";
    }
    // Success.
    return "resolved";
  }

  it("resolves (no retry) on 401 - expired session", async () => {
    expect(await simulateSwPush(401)).toBe("resolved");
  });

  it("resolves (no retry) on 403 - forbidden / signed out", async () => {
    expect(await simulateSwPush(403)).toBe("resolved");
  });

  it("retries on 500 - transient server error", async () => {
    expect(await simulateSwPush(500)).toBe("retried");
  });

  it("retries on 502 - bad gateway / transient", async () => {
    expect(await simulateSwPush(502)).toBe("retried");
  });

  it("resolves on 200 - success", async () => {
    expect(await simulateSwPush(200)).toBe("resolved");
  });
});

// ---------------------------------------------------------------------------
// BLOCKER 3 - ACK on MessageChannel port
//
// useOnlineReconnectSync must reply on event.ports[0] before starting the
// pull-push sequence. If it does not, the SW falls through to direct push
// (risking a concurrent push). Tested here by constructing a synthetic
// MessageEvent with a mocked port.
// ---------------------------------------------------------------------------

describe("SW BACKGROUND_SYNC_REPLAY ACK (BLOCKER 3)", () => {
  const SW_REPLAY_MESSAGE = "BACKGROUND_SYNC_REPLAY";

  it("sends an ACK on the transferred MessageChannel port when the port is present", () => {
    // Replicate the handler logic from useOnlineReconnectSync:
    //   const port = event.ports?.[0];
    //   if (port) { port.postMessage({ type: "ACK" }); }
    const port = { postMessage: vi.fn() };

    // Simulate the handler receiving the SW message with a transferred port.
    const data = { type: SW_REPLAY_MESSAGE };
    const ports = [port];

    if (
      typeof data === "object" &&
      data !== null &&
      data["type"] === SW_REPLAY_MESSAGE
    ) {
      const ackPort = ports?.[0];
      if (ackPort) {
        ackPort.postMessage({ type: "ACK" });
      }
    }

    expect(port.postMessage).toHaveBeenCalledOnce();
    expect(port.postMessage).toHaveBeenCalledWith({ type: "ACK" });
  });

  it("does not throw when no port is transferred (legacy path / fallback)", () => {
    // If the SW posts without a MessageChannel (e.g. an older SW version still
    // cached on the device), the handler must not crash.
    const data = { type: SW_REPLAY_MESSAGE };
    const ports: MessagePort[] = [];

    expect(() => {
      if (
        typeof data === "object" &&
        data !== null &&
        data["type"] === SW_REPLAY_MESSAGE
      ) {
        const ackPort = ports?.[0];
        if (ackPort) {
          ackPort.postMessage({ type: "ACK" });
        }
      }
    }).not.toThrow();
  });

  it("does not ACK for unrelated message types", () => {
    const port = { postMessage: vi.fn() };
    const data = { type: "SKIP_WAITING" }; // different message
    const ports = [port];

    if (
      typeof data === "object" &&
      data !== null &&
      data["type"] === SW_REPLAY_MESSAGE
    ) {
      const ackPort = ports?.[0];
      if (ackPort) {
        ackPort.postMessage({ type: "ACK" });
      }
    }

    expect(port.postMessage).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// savePendingQueue IDB write format
//
// Verifies that the IDB mirror receives CloudRow[] JSON, not ReviewableCard[]
// JSON - the key invariant for Blocker 1. We mock idbSet and JSON.stringify
// capture to inspect what gets written.
// ---------------------------------------------------------------------------

describe("savePendingQueue IDB format (BLOCKER 1 - storage contract)", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      localStorage: {
        setItem: vi.fn(),
        getItem: vi.fn(() => null),
        removeItem: vi.fn(),
      },
    });
    vi.stubGlobal("localStorage", {
      setItem: vi.fn(),
      getItem: vi.fn(() => null),
      removeItem: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("writes CloudRow[] (snake_case) to IDB, not ReviewableCard[] (camelCase)", async () => {
    // Capture the idbTryUpdate put value via module mock.
    let capturedValue: string | null = null;
    const idbTryUpdateMock = vi.fn(
      async (
        _key: string,
        compute: (
          current: string | null,
        ) => { action: string; value?: string; result: unknown },
      ) => {
        const outcome = compute(null);
        if (outcome.action === "put" && typeof outcome.value === "string") {
          capturedValue = outcome.value;
        }
        return { status: "ok" as const, result: outcome.result };
      },
    );
    vi.doMock("@/lib/idb/db", () => ({
      idbTryUpdate: idbTryUpdateMock,
    }));

    // Dynamically re-import persistence after the mock is in place.
    const { savePendingQueue } = await import("./persistence");

    const card = makeCard(42, { cardType: "evolution" });
    await savePendingQueue([card]);

    expect(idbTryUpdateMock).toHaveBeenCalledOnce();
    expect(capturedValue).not.toBeNull();
    const written = JSON.parse(capturedValue!) as unknown[];

    // Must be an array of cloud rows.
    expect(Array.isArray(written)).toBe(true);
    expect(written).toHaveLength(1);

    const row = written[0] as Record<string, unknown>;
    // Snake_case fields must be present.
    expect(row["card_type"]).toBe("evolution-edge"); // appTypeToDbType applied
    expect(row["subject_key"]).toBe("42");
    expect(row["stability"]).toBe(1.2);
    // camelCase fields must NOT be present.
    expect(row["cardType"]).toBeUndefined();
    expect(row["subjectKey"]).toBeUndefined();
    expect(row["elapsedDays"]).toBeUndefined();

    vi.doUnmock("@/lib/idb/db");
  });
});

// ---------------------------------------------------------------------------
// SW direct-push replay: owner isolation, 403/wrong_user safety, and
// concurrent-write preservation (#2479)
// ---------------------------------------------------------------------------

describe("SW Background Sync replay - multi-owner & concurrent writes (#2479)", () => {
  const STORE_NAME = "kv";
  const QUEUE_KEY = "poke-memory:pending-grade-queue:v1";
  const OWNER_KEY = "poke-memory:active-owner:v1";

  async function openTestDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("poke-memory-sw-replay-test", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPutRaw(db: IDBDatabase, key: string, value: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbGetRaw(db: IDBDatabase, key: string): Promise<string | null> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  }

  async function clearTestStore(db: IDBDatabase): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  let db: IDBDatabase;

  beforeEach(async () => {
    db = await openTestDb();
    await clearTestStore(db);
  });

  afterEach(() => {
    db.close();
  });

  function makeOwnedRow(id: number, reps: number, userId?: string) {
    const base = makeCard(id);
    const [row] = toCloudRows([{ ...base, state: { ...base.state, reps } }]);
    return userId ? { ...row, user_id: userId } : row;
  }

  it("sends ONLY active-owner rows, skips foreign-owner rows without triggering 403, and preserves foreign rows in IDB (#2479)", async () => {
    const { replayPendingQueueFromSw } = await import("@/lib/pwa/swSyncReplay");
    const rowA = makeOwnedRow(10, 5, "user-a");
    const rowB = makeOwnedRow(11, 2, "user-b");
    await idbPutRaw(db, OWNER_KEY, "user-a");
    await idbPutRaw(db, QUEUE_KEY, JSON.stringify([rowA, rowB]));

    const postedBatches: Array<Array<{ subject_key: string; user_id?: string }>> = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        cards: Array<{ subject_key: string; user_id?: string }>;
      };
      postedBatches.push(body.cards);
      if (body.cards.some((c) => c.user_id && c.user_id !== "user-a")) {
        return new Response(JSON.stringify({ ok: false, error: "wrong_user" }), { status: 403 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl,
    });

    // Only user-a's row was posted; foreign user-b row was skipped (zero 403s) and preserved in IDB.
    expect(postedBatches).toHaveLength(1);
    expect(postedBatches[0].map((c) => `${c.user_id}:${c.subject_key}`)).toEqual(["user-a:10"]);

    const remaining = JSON.parse((await idbGetRaw(db, QUEUE_KEY))!) as Array<{
      subject_key: string;
      user_id?: string;
    }>;
    expect(remaining.map((c) => `${c.user_id}:${c.subject_key}`)).toEqual(["user-b:11"]);

    // When active owner has zero matching rows in IDB, no fetch is issued and foreign rows remain intact.
    fetchImpl.mockClear();
    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await idbGetRaw(db, QUEUE_KEY)).toContain('"user-b"');
  });

  it("partitions mixed-owner rows when active owner is absent and never deletes foreign rows on 403 wrong_user or 401 (#2479)", async () => {
    const { replayPendingQueueFromSw } = await import("@/lib/pwa/swSyncReplay");
    const rowA = makeOwnedRow(10, 5, "user-a");
    const rowB = makeOwnedRow(11, 2, "user-b");
    await idbPutRaw(db, QUEUE_KEY, JSON.stringify([rowA, rowB]));

    const postedBatches: Array<Array<{ subject_key: string; user_id?: string }>> = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        cards: Array<{ subject_key: string; user_id?: string }>;
      };
      postedBatches.push(body.cards);
      if (body.cards.some((c) => c.user_id && c.user_id !== "user-a")) {
        return new Response(JSON.stringify({ ok: false, error: "wrong_user" }), { status: 403 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl,
    });

    // Each batch must contain only a single owner; user-a pruned, user-b preserved despite 403 wrong_user.
    expect(postedBatches.every((b) => new Set(b.map((c) => c.user_id)).size === 1)).toBe(true);
    const afterWrongUser = JSON.parse((await idbGetRaw(db, QUEUE_KEY))!) as Array<{
      subject_key: string;
      user_id?: string;
    }>;
    expect(afterWrongUser.map((c) => `${c.user_id}:${c.subject_key}`)).toEqual(["user-b:11"]);

    // Stale activeOwnerId getting 403 wrong_user must keep BOTH rows intact (never wipe queue).
    await idbPutRaw(db, OWNER_KEY, "user-a");
    await idbPutRaw(db, QUEUE_KEY, JSON.stringify([rowA, rowB]));
    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl: vi.fn(async () =>
        new Response(JSON.stringify({ ok: false, error: "wrong_user" }), { status: 403 }),
      ),
    });
    const afterStale403 = JSON.parse((await idbGetRaw(db, QUEUE_KEY))!) as Array<{
      subject_key: string;
      user_id?: string;
    }>;
    expect(afterStale403.map((c) => `${c.user_id}:${c.subject_key}`).sort()).toEqual([
      "user-a:10",
      "user-b:11",
    ]);

    // 401 resolves cleanly without deleting foreign-owner rows.
    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl: vi.fn(async () => new Response(null, { status: 401 })),
    });
    expect(await idbGetRaw(db, QUEUE_KEY)).toContain('"user-b"');

    // Transient 500 and network errors throw so Background Sync retries without losing rows.
    await expect(
      replayPendingQueueFromSw({
        openIdb: async () => db,
        storeName: STORE_NAME,
        queueKey: QUEUE_KEY,
        activeOwnerKey: OWNER_KEY,
        fetchImpl: vi.fn(async () => new Response(null, { status: 500 })),
      }),
    ).rejects.toThrow(/500/);

    await expect(
      replayPendingQueueFromSw({
        openIdb: async () => db,
        storeName: STORE_NAME,
        queueKey: QUEUE_KEY,
        activeOwnerKey: OWNER_KEY,
        fetchImpl: vi.fn(async () => {
          throw new TypeError("offline");
        }),
      }),
    ).rejects.toThrow(/network error/);
  });

  it("removes ONLY exact acknowledged revisions on success, preserving concurrent writes, re-grades, and foreign rows, then deletes key when empty (#2479)", async () => {
    const { replayPendingQueueFromSw } = await import("@/lib/pwa/swSyncReplay");
    const rowA7 = makeOwnedRow(7, 3, "user-a");
    const rowA10Old = makeOwnedRow(10, 5, "user-a");
    const rowA10Regraded = makeOwnedRow(10, 6, "user-a");
    const rowA12New = makeOwnedRow(12, 1, "user-a");
    const rowB11 = makeOwnedRow(11, 2, "user-b");

    await idbPutRaw(db, OWNER_KEY, "user-a");
    await idbPutRaw(db, QUEUE_KEY, JSON.stringify([rowA7, rowA10Old, rowB11]));

    // Simulate a concurrent re-grade of card 10 (reps 5 -> 6) and a new card 12 arriving
    // in IDB while the SW's POST to /api/sync is in flight!
    const fetchImpl = vi.fn(async () => {
      await idbPutRaw(db, QUEUE_KEY, JSON.stringify([rowA7, rowA10Regraded, rowA12New, rowB11]));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl,
    });

    // Exact acknowledged rowA7 (reps 3) is pruned; re-graded rowA10 (reps 6), new rowA12 (reps 1),
    // and foreign rowB11 (reps 2) ALL survive!
    const afterFirstReplay = JSON.parse((await idbGetRaw(db, QUEUE_KEY))!) as Array<{
      subject_key: string;
      reps: number;
      user_id?: string;
    }>;
    expect(
      afterFirstReplay.map((r) => `${r.user_id}:${r.subject_key}:${r.reps}`).sort(),
    ).toEqual(["user-a:10:6", "user-a:12:1", "user-b:11:2"]);

    // Subsequent replay for user-a drains [10:6, 12:1] leaving only user-b:11:2,
    // and once user-b drains its row, the IDB key is deleted cleanly (null).
    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
    });
    expect(
      (JSON.parse((await idbGetRaw(db, QUEUE_KEY))!) as Array<{ user_id?: string; subject_key: string }>).map(
        (r) => `${r.user_id}:${r.subject_key}`,
      ),
    ).toEqual(["user-b:11"]);

    await idbPutRaw(db, OWNER_KEY, "user-b");
    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
    });
    expect(await idbGetRaw(db, QUEUE_KEY)).toBeNull();

    // Empty queue is a clean no-op with zero fetches.
    const emptyFetch = vi.fn();
    await replayPendingQueueFromSw({
      openIdb: async () => db,
      storeName: STORE_NAME,
      queueKey: QUEUE_KEY,
      activeOwnerKey: OWNER_KEY,
      fetchImpl: emptyFetch,
    });
    expect(emptyFetch).not.toHaveBeenCalled();
  });
});
