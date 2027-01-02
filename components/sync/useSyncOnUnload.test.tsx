/**
 * Tests for useSyncOnUnload (#581). The hook registers visibilitychange and
 * pagehide listeners. visibilitychange uses fetch+keepalive (response code
 * observable, partial failure surfaces as `lastPushFailed: true`); pagehide
 * uses sendBeacon (response invisible, trusts the browser's "queued" boolean).
 */

import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { DataClient } from "@/lib/db/client";
import { useSyncOnUnload } from "@/lib/sync/useSyncOnUnload";
import { buildBeaconPayload } from "@/lib/sync/cloud";
import type { SyncStatus } from "@/lib/sync/persistence";

vi.mock("@/lib/sync/cloud", () => ({
  buildBeaconPayload: vi.fn(
    (cards, gradeLog) =>
      new Blob([JSON.stringify({ cards, gradeLog })], { type: "application/json" }),
  ),
}));

vi.mock("@/lib/sync/persistence", () => ({
  loadSyncStatus: vi.fn(),
  saveSyncStatus: vi.fn(),
  loadPendingQueue: vi.fn(() => []),
  savePendingQueue: vi.fn(),
  clearPendingQueue: vi.fn(),
  clearPendingQueueIdbMirror: vi.fn(),
}));

vi.mock("@/lib/sync/backgroundSync", () => ({
  registerBackgroundSync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/sync/structuralError", () => ({
  markStructuralSyncError: vi.fn(),
  clearStructuralSyncError: vi.fn(),
  getStructuralSyncError: vi.fn(() => null),
  hasStructuralProbeBeenAttempted: vi.fn(() => false),
  markStructuralProbeAttempted: vi.fn(),
  resetStructuralProbe: vi.fn(),
}));

import {
  loadSyncStatus,
  saveSyncStatus,
  loadPendingQueue,
  savePendingQueue,
  clearPendingQueue,
  clearPendingQueueIdbMirror,
} from "@/lib/sync/persistence";
import { registerBackgroundSync } from "@/lib/sync/backgroundSync";
import { markStructuralSyncError } from "@/lib/sync/structuralError";
import type { UnsyncedSnapshot } from "@/lib/sync/usePerGradeSync";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";

const FAKE_CLIENT = {} as unknown as DataClient;
const FAKE_USER = "00000000-0000-0000-0000-000000000000";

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

function mockUnsynced(
  count: number,
  extra: { gradeLog?: GradeLogEntry[] } = {},
) {
  return (): UnsyncedSnapshot => ({
    cards: Array.from({ length: count }, (_, i) => ({
      id: i,
      cardType: "name",
      subjectKey: String(i),
    })) as never[],
    gradeLog: extra.gradeLog ?? [],
  });
}

function fireVisibilityHidden() {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  window.dispatchEvent(new Event("visibilitychange"));
}

function firePagehide() {
  window.dispatchEvent(new Event("pagehide"));
}

describe("useSyncOnUnload - pagehide path (sendBeacon)", () => {
  let beacon: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    // jsdom does not define navigator.sendBeacon by default; install a fake.
    beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", {
      value: beacon,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(navigator, "sendBeacon", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    vi.clearAllMocks();
  });

  it("stamps lastPushAt when sendBeacon queues successfully", () => {
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));

    act(() => firePagehide());

    expect(beacon).toHaveBeenCalledOnce();
    expect(saveSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        lastPushFailed: false,
        failedCardCount: 0,
        lastPushAt: expect.any(String),
      }),
    );
  });

  it("flags failure when sendBeacon rejects", () => {
    beacon.mockReturnValue(false);
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(3)));

    act(() => firePagehide());

    expect(saveSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        lastPushFailed: true,
        failedCardCount: 3,
      }),
    );
  });

  it("skips entirely when there are no unsynced cards", () => {
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(0)));

    act(() => firePagehide());

    expect(beacon).not.toHaveBeenCalled();
    expect(saveSyncStatus).not.toHaveBeenCalled();
  });
});

describe("useSyncOnUnload - visibilitychange path (fetch+keepalive)", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    fetchSpy = vi.spyOn(global, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("treats 2xx as success: lastPushFailed false, lastPushAt stamped", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => fireVisibilityHidden());

    await waitFor(() =>
      expect(saveSyncStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          lastPushFailed: false,
          failedCardCount: 0,
          lastPushAt: expect.any(String),
        }),
      ),
    );
  });

  it("treats 502 (partial_failure) as failure: lastPushFailed true, failedCardCount preserved", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 502 }));

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(5)));
    act(() => fireVisibilityHidden());

    await waitFor(() =>
      expect(saveSyncStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          lastPushFailed: true,
          failedCardCount: 5,
        }),
      ),
    );
    // lastPushAt must NOT be stamped on failure - UI would otherwise show
    // "Last synced: just now" while cloud is still inconsistent.
    const call = vi.mocked(saveSyncStatus).mock.calls.at(-1)?.[0];
    expect(call?.lastPushAt).toBe(null);
  });

  it("treats network rejection as failure", async () => {
    fetchSpy.mockRejectedValue(new TypeError("network down"));

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(1)));
    act(() => fireVisibilityHidden());

    await waitFor(() =>
      expect(saveSyncStatus).toHaveBeenCalledWith(
        expect.objectContaining({
          lastPushFailed: true,
          failedCardCount: 1,
        }),
      ),
    );
  });

  it("passes keepalive: true so the request survives the page hide", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(1)));
    act(() => fireVisibilityHidden());

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe("POST");
  });

  it("calls markStructuralSyncError when the route returns 409 with structural_error body (#1358 FIX 4)", async () => {
    // The route returns HTTP 409 with { error: "structural_error", code: "42P10" }
    // when a structural (never-transient) SQLSTATE is detected server-side.
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ error: "structural_error", code: "42P10" }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      }),
    );

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => fireVisibilityHidden());

    await waitFor(() =>
      expect(vi.mocked(markStructuralSyncError)).toHaveBeenCalledWith("42P10"),
    );
    // The generic failure path also runs (lastPushFailed: true).
    expect(saveSyncStatus).toHaveBeenCalledWith(
      expect.objectContaining({ lastPushFailed: true }),
    );
  });

  it("preserves structuralSyncError in saveSyncStatus after 409: loadSyncStatus re-read, not stale prev (#1414)", async () => {
    // Regression guard for the stale-snapshot overwrite race:
    // markStructuralSyncError writes { structuralSyncError: "42P10" } to
    // localStorage. If saveSyncStatus is called with the pre-fetch `prev`
    // snapshot as its base, that field gets spread back to null.
    //
    // This test simulates the sequence by configuring loadSyncStatus to return
    // the updated value (with structuralSyncError set) AFTER markStructuralSyncError
    // has run - exactly what a fresh re-read of localStorage would return. If the
    // production code still spreads the stale `prev` instead of calling
    // loadSyncStatus() after the mark, this assertion fails.
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ error: "structural_error", code: "42P10" }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      }),
    );

    // Simulate markStructuralSyncError updating localStorage by making the
    // SECOND call to loadSyncStatus (inside saveSyncStatus base object) return
    // a status that already has structuralSyncError set.
    let loadCallCount = 0;
    vi.mocked(loadSyncStatus).mockImplementation(() => {
      loadCallCount += 1;
      // First call: pre-fetch snapshot (prev). Second call: post-mark re-read.
      if (loadCallCount === 1) return ZERO_STATUS;
      return { ...ZERO_STATUS, structuralSyncError: "42P10", lastPushFailed: true, lastPushAttemptAt: new Date().toISOString() };
    });

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => fireVisibilityHidden());

    await waitFor(() => expect(vi.mocked(saveSyncStatus)).toHaveBeenCalled());

    // The payload passed to saveSyncStatus must carry the structural code - it
    // came from the fresh loadSyncStatus() re-read, not the stale pre-fetch prev.
    const lastCall = vi.mocked(saveSyncStatus).mock.calls.at(-1)?.[0];
    expect(lastCall?.structuralSyncError).toBe("42P10");
  });

  it("does NOT call markStructuralSyncError on a 502 (transient failure)", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 502 }));

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => fireVisibilityHidden());

    await waitFor(() => expect(saveSyncStatus).toHaveBeenCalled());
    expect(vi.mocked(markStructuralSyncError)).not.toHaveBeenCalled();
  });
});

// ─── Pre-beacon pending-queue persistence (#1288) ─────────────────────────────
//
// useSyncOnUnload must persist the unsynced cards to localStorage BEFORE
// sending the beacon / fetch. This guarantees that if the beacon fails AND the
// OS kills the page before the 500 ms debounce or React cleanup runs, the cards
// survive in the persisted queue for useOnlineReconnectSync on the next open.

describe("useSyncOnUnload - pre-beacon queue persistence (#1288)", () => {
  let beacon: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", {
      value: beacon,
      configurable: true,
      writable: true,
    });
    fetchSpy = vi.spyOn(global, "fetch");
    vi.clearAllMocks();
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
  });

  afterEach(() => {
    Object.defineProperty(navigator, "sendBeacon", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    fetchSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("persists the queue to localStorage before calling sendBeacon (pagehide)", () => {
    const callOrder: string[] = [];
    vi.mocked(savePendingQueue).mockImplementation(async () => { callOrder.push("savePendingQueue"); });
    beacon.mockImplementation(() => { callOrder.push("sendBeacon"); return true; });

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => firePagehide());

    expect(callOrder.indexOf("savePendingQueue")).toBeLessThan(callOrder.indexOf("sendBeacon"));
  });

  it("persists the queue to localStorage before calling fetch (visibilitychange)", async () => {
    const callOrder: string[] = [];
    vi.mocked(savePendingQueue).mockImplementation(async () => { callOrder.push("savePendingQueue"); });
    fetchSpy.mockImplementation(async () => {
      callOrder.push("fetch");
      return new Response(null, { status: 200 });
    });

    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => fireVisibilityHidden());

    await waitFor(() => expect(callOrder).toContain("fetch"));
    expect(callOrder.indexOf("savePendingQueue")).toBeLessThan(callOrder.indexOf("fetch"));
  });

  it("keeps the localStorage queue and clears only the IDB mirror after sendBeacon queues (pagehide, #2479)", () => {
    beacon.mockReturnValue(true);
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => firePagehide());

    // localStorage queue must stay until confirmed by a later pull or drain,
    // because sendBeacon cannot observe a 401/403/502 server refusal.
    expect(savePendingQueue).toHaveBeenCalledWith(expect.any(Array), { mirrorIdb: false });
    expect(clearPendingQueue).not.toHaveBeenCalled();
    expect(clearPendingQueueIdbMirror).toHaveBeenCalledOnce();
  });

  it("mirrors the queue to IDB and does NOT clear it after a failed sendBeacon (pagehide)", () => {
    beacon.mockReturnValue(false);
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => firePagehide());

    expect(clearPendingQueue).not.toHaveBeenCalled();
    expect(clearPendingQueueIdbMirror).not.toHaveBeenCalled();
    // Full savePendingQueue (with IDB mirror) runs so Background Sync can replay it.
    expect(savePendingQueue).toHaveBeenLastCalledWith(expect.any(Array));
  });

  it("clears the queue after a successful fetch (visibilitychange)", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));
    act(() => fireVisibilityHidden());

    await waitFor(() => expect(clearPendingQueue).toHaveBeenCalled());
  });

  it("does NOT clear the queue when no unsynced cards", () => {
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(0)));
    act(() => firePagehide());

    expect(savePendingQueue).not.toHaveBeenCalled();
    expect(clearPendingQueue).not.toHaveBeenCalled();
  });
});

// ─── Superuser write-guard (#754) ─────────────────────────────────────────────
//
// ReviewSession.tsx passes null client/userId to useSyncOnUnload when
// anyFlagOn is true, so neither the pagehide nor visibilitychange path can fire
// a beacon or fetch during a QA session. These tests verify the null short-circuit
// holds for both transport paths.

describe("useSyncOnUnload - superuser write-guard (null client/userId)", () => {
  let beacon: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", {
      value: beacon,
      configurable: true,
      writable: true,
    });
    fetchSpy = vi.spyOn(global, "fetch");
  });

  afterEach(() => {
    Object.defineProperty(navigator, "sendBeacon", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    fetchSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("does not call sendBeacon on pagehide when client is null (superuser guarded)", () => {
    // Simulates ReviewSession.tsx passing syncClient=null when anyFlagOn is true.
    renderHook(() => useSyncOnUnload(null, FAKE_USER, mockUnsynced(2)));

    act(() => firePagehide());

    expect(beacon).not.toHaveBeenCalled();
    expect(saveSyncStatus).not.toHaveBeenCalled();
  });

  it("does not call sendBeacon on pagehide when userId is null (superuser guarded)", () => {
    // Simulates ReviewSession.tsx passing syncUserId=null when anyFlagOn is true.
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, null, mockUnsynced(2)));

    act(() => firePagehide());

    expect(beacon).not.toHaveBeenCalled();
    expect(saveSyncStatus).not.toHaveBeenCalled();
  });

  it("does not call sendBeacon on pagehide when both client and userId are null (superuser guarded)", () => {
    // The canonical superuser-guarded call: both are null simultaneously.
    renderHook(() => useSyncOnUnload(null, null, mockUnsynced(3)));

    act(() => firePagehide());

    expect(beacon).not.toHaveBeenCalled();
    expect(saveSyncStatus).not.toHaveBeenCalled();
  });

  it("does not call fetch on visibilitychange when client is null (superuser guarded)", async () => {
    renderHook(() => useSyncOnUnload(null, FAKE_USER, mockUnsynced(2)));

    act(() => fireVisibilityHidden());

    // Settle any microtasks - the hook should not have started an async path.
    await Promise.resolve();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(saveSyncStatus).not.toHaveBeenCalled();
  });

  it("does not call fetch on visibilitychange when userId is null (superuser guarded)", async () => {
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, null, mockUnsynced(2)));

    act(() => fireVisibilityHidden());

    await Promise.resolve();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(saveSyncStatus).not.toHaveBeenCalled();
  });
});

// ─── Background Sync registration (#1054) ────────────────────────────────────
//
// When a push fails, useSyncOnUnload should register the Background Sync tag
// so the service worker can replay the queue after the app is closed.

describe("useSyncOnUnload - Background Sync registration (#1054)", () => {
  let beacon: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", {
      value: beacon,
      configurable: true,
      writable: true,
    });
    fetchSpy = vi.spyOn(global, "fetch");
    vi.clearAllMocks();
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    vi.mocked(registerBackgroundSync).mockResolvedValue(undefined);
  });

  afterEach(() => {
    Object.defineProperty(navigator, "sendBeacon", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    fetchSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("registers Background Sync when sendBeacon is rejected (beacon returns false)", async () => {
    beacon.mockReturnValue(false);
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));

    act(() => firePagehide());

    // registerBackgroundSync is called asynchronously (void fire-and-forget).
    await waitFor(() => expect(registerBackgroundSync).toHaveBeenCalledOnce());
  });

  it("does NOT register Background Sync when sendBeacon succeeds", () => {
    beacon.mockReturnValue(true);
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(2)));

    act(() => firePagehide());

    expect(registerBackgroundSync).not.toHaveBeenCalled();
  });

  it("registers Background Sync when fetch returns non-2xx (visibilitychange path)", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 502 }));
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(3)));

    act(() => fireVisibilityHidden());

    await waitFor(() => expect(registerBackgroundSync).toHaveBeenCalledOnce());
  });

  it("does NOT register Background Sync when fetch succeeds (visibilitychange path)", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(3)));

    act(() => fireVisibilityHidden());

    await waitFor(() => expect(saveSyncStatus).toHaveBeenCalled());
    expect(registerBackgroundSync).not.toHaveBeenCalled();
  });

  it("registers Background Sync when fetch throws (network offline)", async () => {
    fetchSpy.mockRejectedValue(new TypeError("network down"));
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(1)));

    act(() => fireVisibilityHidden());

    await waitFor(() => expect(registerBackgroundSync).toHaveBeenCalledOnce());
  });
});

// #2052: pagehide closes the undo window, so the just-committed held grade's
// grade-log entry rides the beacon; visibilitychange leaves the hold to the
// hidden-grace timer but must never wipe the held card's local durability copy.
describe("useSyncOnUnload - undo hold (#2052)", () => {
  let beacon: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  const entry: GradeLogEntry = { date: "2026-05-13", grade: 4, cardType: "name", occurredAt: 42 };

  beforeEach(() => {
    vi.mocked(loadSyncStatus).mockReturnValue(ZERO_STATUS);
    beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true, writable: true });
    fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true, writable: true });
    fetchSpy.mockRestore();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    vi.clearAllMocks();
  });

  it("pagehide asks the source to commit (final=true) and puts the held grade-log entry in the beacon", () => {
    const getUnsynced = vi.fn(() => mockUnsynced(1, { gradeLog: [entry] })());
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, getUnsynced));

    act(() => firePagehide());

    expect(getUnsynced).toHaveBeenCalledWith(true);
    expect(buildBeaconPayload).toHaveBeenCalledWith(expect.any(Array), [entry], expect.any(String));
    expect(beacon).toHaveBeenCalledOnce();
  });

  it("pagehide with ONLY a held grade-log entry (in-step grade, no cards) still sends the beacon", () => {
    renderHook(() =>
      useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(0, { gradeLog: [entry] })),
    );

    act(() => firePagehide());

    expect(beacon).toHaveBeenCalledOnce();
    expect(buildBeaconPayload).toHaveBeenCalledWith([], [entry], expect.any(String));
  });

  it("pagehide after an undo (nothing held, nothing queued) sends nothing", () => {
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(0)));

    act(() => firePagehide());

    expect(beacon).not.toHaveBeenCalled();
  });

  it("visibilitychange asks the source WITHOUT committing (final=false)", async () => {
    const getUnsynced = vi.fn(() => mockUnsynced(1)());
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, getUnsynced));

    act(() => fireVisibilityHidden());

    expect(getUnsynced).toHaveBeenCalledWith(false);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
  });

  it("visibilitychange never writes the persisted queue for a held grade: it has its own key (#2052)", async () => {
    // The hook reports only committed cards; a held grade is invisible here.
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(0)));

    act(() => fireVisibilityHidden());

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(savePendingQueue).not.toHaveBeenCalled();
    expect(clearPendingQueue).not.toHaveBeenCalled();
  });

  it("pagehide is NOT skipped while a visibilitychange fetch is still in flight (commit + beacon)", async () => {
    // A fetch that never settles keeps pushingRef true.
    fetchSpy.mockReturnValue(new Promise(() => {}));
    const getUnsynced = vi.fn((final: boolean) =>
      final ? mockUnsynced(1, { gradeLog: [entry] })() : mockUnsynced(1)(),
    );
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, getUnsynced));

    act(() => fireVisibilityHidden());
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());

    act(() => firePagehide());

    expect(getUnsynced).toHaveBeenLastCalledWith(true);
    expect(beacon).toHaveBeenCalledOnce();
    expect(buildBeaconPayload).toHaveBeenLastCalledWith(expect.any(Array), [entry], expect.any(String));
  });

  it("a second visibilitychange while a fetch is in flight is still skipped", async () => {
    fetchSpy.mockReturnValue(new Promise(() => {}));
    const getUnsynced = vi.fn(() => mockUnsynced(1)());
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, getUnsynced));

    act(() => fireVisibilityHidden());
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    act(() => fireVisibilityHidden());

    expect(getUnsynced).toHaveBeenCalledTimes(1);
  });

  it("after a successful visibilitychange push the persisted queue is cleared", async () => {
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, mockUnsynced(1)));

    act(() => fireVisibilityHidden());

    await waitFor(() => expect(clearPendingQueue).toHaveBeenCalledOnce());
  });

  it("older visibilitychange 200 does not clear a newer refused pagehide grade or clobber its failure status (#2479)", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchSpy.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const cardA = {
      id: 1,
      cardType: "name",
      subjectKey: "1",
      locale: "en",
      state: {
        reps: 2,
        lapses: 0,
        lastReview: "2026-05-10",
        firstSeen: "2026-05-01",
        stability: 5,
        difficulty: 5,
        scheduledDays: 5,
        dueDate: "2026-05-15",
        fsrsState: "review",
        learningStep: null,
        stepStartedAt: null,
        seenInPasture: false,
        hiddenSince: null,
      },
    } as never;
    const cardB = {
      id: 2,
      cardType: "name",
      subjectKey: "2",
      locale: "en",
      state: {
        reps: 3,
        lapses: 0,
        lastReview: "2026-05-10",
        firstSeen: "2026-05-01",
        stability: 8,
        difficulty: 5,
        scheduledDays: 8,
        dueDate: "2026-05-18",
        fsrsState: "review",
        learningStep: null,
        stepStartedAt: null,
        seenInPasture: false,
        hiddenSince: null,
      },
    } as never;

    const getUnsynced = vi.fn((final: boolean) => ({
      cards: final ? [cardA, cardB] : [cardA],
      gradeLog: [],
    }));

    beacon.mockReturnValue(false);
    renderHook(() => useSyncOnUnload(FAKE_CLIENT, FAKE_USER, getUnsynced));

    // 1. visibilitychange starts fetching [cardA].
    act(() => fireVisibilityHidden());
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());

    // 2. Before fetch resolves, pagehide fires with newer [cardA, cardB] and beacon is refused.
    act(() => firePagehide());
    expect(saveSyncStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({
        lastPushFailed: true,
        failedCardCount: 2,
      }),
    );

    const statusCallsAfterPagehide = vi.mocked(saveSyncStatus).mock.calls.length;

    // 3. Older visibilitychange fetch resolves 200 OK: must NOT clear pagehide's
    //    refused queue or overwrite its failed status.
    await act(async () => {
      resolveFetch(new Response(null, { status: 200 }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(clearPendingQueue).not.toHaveBeenCalled();
    expect(vi.mocked(saveSyncStatus).mock.calls.length).toBe(statusCallsAfterPagehide);
  });

  it("acknowledges only matching card revisions when a newer card entered the persisted queue during visibilitychange (#2479)", async () => {
    const cardA = {
      id: 1,
      cardType: "name",
      subjectKey: "1",
      locale: "en",
      state: {
        reps: 2,
        lapses: 0,
        lastReview: "2026-05-10",
        firstSeen: "2026-05-01",
        stability: 5,
        difficulty: 5,
        scheduledDays: 5,
        dueDate: "2026-05-15",
        fsrsState: "review",
        learningStep: null,
        stepStartedAt: null,
        seenInPasture: false,
        hiddenSince: null,
      },
    } as never;
    const cardB = {
      id: 2,
      cardType: "name",
      subjectKey: "2",
      locale: "en",
      state: {
        reps: 3,
        lapses: 0,
        lastReview: "2026-05-10",
        firstSeen: "2026-05-01",
        stability: 8,
        difficulty: 5,
        scheduledDays: 8,
        dueDate: "2026-05-18",
        fsrsState: "review",
        learningStep: null,
        stepStartedAt: null,
        seenInPasture: false,
        hiddenSince: null,
      },
    } as never;

    vi.mocked(loadPendingQueue).mockReturnValue([cardA, cardB]);
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 200 }));

    renderHook(() =>
      useSyncOnUnload(FAKE_CLIENT, FAKE_USER, () => ({ cards: [cardA], gradeLog: [] })),
    );

    act(() => fireVisibilityHidden());

    await waitFor(() =>
      expect(savePendingQueue).toHaveBeenLastCalledWith([cardB], { acknowledged: [cardA] }),
    );
    expect(clearPendingQueue).not.toHaveBeenCalled();
    vi.mocked(loadPendingQueue).mockReturnValue([]);
  });
});
