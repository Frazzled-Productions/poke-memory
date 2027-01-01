import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pullAndMerge, SYNC_PULL_APPLIED_EVENT } from "@/lib/sync/pullAndMerge";
import type { CloudRow } from "@/lib/sync/cloud";
import type { DataClient } from "@/lib/db/client";
import { SEED_POKEMON, SEED_EVOLUTION_CARDS } from "@/lib/pokemon/seed";
import { _primeSeed, _resetSeedAsyncCache } from "@/lib/pokemon/seed-async";
import { buildSession, DEFAULT_LIMITS, type ReviewableCard } from "@/lib/review/session";
import { loadSession, saveSession } from "@/lib/review/persistence";
import { loadSyncStatus, saveSyncStatus } from "@/lib/sync/persistence";
import { __resetForTests, idbTurnOff, isIdbAvailable, openAppDb, STORE_KV } from "@/lib/idb/db";
import { createRng } from "@/lib/testing/property";
import { addDaysToIsoDate } from "@/lib/utils/dates";

const SEED = SEED_POKEMON.slice(0, 6);
const EVO_SEED = SEED_EVOLUTION_CARDS.slice(0, 4);

function makeStorageMock() {
  const store = new Map<string, string>();
  return {
    store,
    api: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
    },
  };
}

async function resetIdb() {
  await __resetForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase("poke-memory");
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

type FakeCloudConfig = {
  /** Called for every card_reviews select; return a Promise so tests can suspend the pull. */
  cardRows: (callIndex: number) => Promise<CloudRow[]>;
  settingsRow?: () => Promise<Record<string, unknown> | null>;
};

/**
 * Minimal DataClient stub that speaks the query-builder chain used by
 * pullSession, pullUserSettingsRow, pullStreak, pullGradeLog, and
 * pullPushSubscriptionCount, letting tests suspend the cloud pull at will.
 */
function makeFakeClient(config: FakeCloudConfig): DataClient {
  let cardSelectCalls = 0;

  return {
    from(table: string) {
      const execute = async (): Promise<{ data: unknown; error: null; count: number | null }> => {
        if (table === "card_reviews") {
          cardSelectCalls += 1;
          const rows = await config.cardRows(cardSelectCalls);
          return { data: rows, error: null, count: rows.length };
        }
        if (table === "user_settings") {
          const row = config.settingsRow ? await config.settingsRow() : null;
          return { data: row, error: null, count: row ? 1 : 0 };
        }
        if (table === "streak_days" || table === "grade_log") {
          return { data: [], error: null, count: 0 };
        }
        if (table === "push_subscriptions") {
          return { data: null, error: null, count: 0 };
        }
        return { data: [], error: null, count: 0 };
      };

      const query: Record<string, unknown> = {
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      for (const method of ["select", "eq", "gt", "order", "range", "limit", "maybeSingle", "upsert", "update"]) {
        query[method] = () => query;
      }
      return query;
    },
  } as unknown as DataClient;
}

function makeCloudRow(
  subjectKey: string,
  overrides: Partial<CloudRow> = {},
): CloudRow {
  return {
    card_type: "name",
    subject_key: subjectKey,
    locale: "en",
    stability: 10,
    difficulty: 5,
    elapsed_days: 1,
    scheduled_days: 7,
    reps: 2,
    lapses: 0,
    fsrs_state: "review",
    due_date: "2026-12-30",
    last_review: "2026-12-20",
    first_seen: "2026-12-01",
    hidden_since: null,
    seen_in_pasture: false,
    updated_at: "2026-12-20T12:00:00.000Z",
    ...overrides,
  };
}

function findCard(cards: readonly ReviewableCard[], subjectKey: string, locale = "en"): ReviewableCard {
  const found = cards.find(
    (c) => c.cardType === "name" && c.subjectKey === subjectKey && (c.locale ?? "en") === locale,
  );
  if (!found) {
    throw new Error(`Card name:${subjectKey}:${locale} not found`);
  }
  return found;
}

describe("pullAndMerge: in-flight local grades during cloud pull (#2481)", () => {
  let dispatched: Event[];

  beforeEach(async () => {
    await resetIdb();
    dispatched = [];
    const storage = makeStorageMock();

    vi.stubGlobal("localStorage", storage.api);
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: storage.api,
      dispatchEvent: (e: Event) => {
        dispatched.push(e);
        return true;
      },
    });
    vi.stubGlobal(
      "StorageEvent",
      class extends Event {
        key: string | null;
        storageArea: unknown;
        newValue: string | null;
        constructor(
          type: string,
          init: { key?: string | null; storageArea?: unknown; newValue?: string | null } = {},
        ) {
          super(type);
          this.key = init.key ?? null;
          this.storageArea = init.storageArea ?? null;
          this.newValue = init.newValue ?? null;
        }
      },
    );
    vi.stubGlobal(
      "CustomEvent",
      class extends Event {
        detail: unknown;
        constructor(type: string, init?: { detail?: unknown }) {
          super(type);
          this.detail = init?.detail;
        }
      },
    );

    _primeSeed({
      seedPokemon: SEED,
      seedEvolutionCards: EVO_SEED,
      seedReverseEvolutionCards: [],
    });
  });

  afterEach(() => {
    _resetSeedAsyncCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("preserves a local grade saved while a warm pull is in flight and still applies cloud updates to untouched cards", async () => {
    const initialCards = buildSession(SEED, [], new Date("2026-12-25T10:00:00Z")).map((c) => {
      if (c.cardType === "name" && c.subjectKey === "4") {
        // Charmander: locally at 2 reps before the pull starts (exact #2481 shape).
        return {
          ...c,
          state: {
            ...c.state,
            reps: 2,
            stability: 6,
            difficulty: 5,
            scheduledDays: 6,
            fsrsState: "review" as const,
            firstSeen: "2026-12-01",
            lastReview: "2026-12-20",
            dueDate: "2026-12-25",
          },
        };
      }
      if (c.cardType === "name" && c.subjectKey === "1") {
        // Bulbasaur: untouched locally, will receive a newer cloud update.
        return {
          ...c,
          state: {
            ...c.state,
            reps: 1,
            stability: 3,
            difficulty: 5,
            scheduledDays: 3,
            fsrsState: "review" as const,
            firstSeen: "2026-12-01",
            lastReview: "2026-12-19",
            dueDate: "2026-12-22",
          },
        };
      }
      return c;
    });
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    saveSyncStatus({
      ...loadSyncStatus(),
      lastPullAt: "2026-12-24T12:00:00.000Z",
      ownerUserId: "user-1",
    });

    const gate = deferred<CloudRow[]>();
    const client = makeFakeClient({
      cardRows: () => gate.promise,
    });

    // Start pullAndMerge; it reads initial session and suspends on cloud pull.
    const pullPromise = pullAndMerge(client, "user-1");

    // Yield microtasks so pullAndMerge has completed its initial readSession and
    // is awaiting the network wave.
    await new Promise((r) => setTimeout(r, 10));

    // User grades Charmander (reps 2 -> 3) while the pull is in flight.
    const gradedCards = initialCards.map((c) =>
      c.cardType === "name" && c.subjectKey === "4"
        ? {
            ...c,
            state: {
              ...c.state,
              reps: 3,
              stability: 14,
              scheduledDays: 14,
              lastReview: "2026-12-25",
              dueDate: "2027-01-08",
            },
          }
        : c,
    );
    expect(await saveSession({ cards: gradedCards, limits: DEFAULT_LIMITS })).toEqual({ ok: true });

    // Cloud responds with stale Charmander (reps 2) and newer Bulbasaur (reps 5).
    gate.resolve([
      makeCloudRow("4", {
        reps: 2,
        last_review: "2026-12-20",
        updated_at: "2026-12-25T09:00:00.000Z",
      }),
      makeCloudRow("1", {
        reps: 5,
        stability: 24,
        scheduled_days: 24,
        last_review: "2026-12-25",
        due_date: "2027-01-18",
        updated_at: "2026-12-25T09:30:00.000Z",
      }),
    ]);

    expect(await pullPromise).toBe("ok");

    const saved = await loadSession();
    expect(saved).not.toBeNull();
    // In-flight local grade on Charmander MUST survive (3 reps, not clobbered back to 2).
    expect(findCard(saved!.cards, "4").state.reps).toBe(3);
    expect(findCard(saved!.cards, "4").state.lastReview).toBe("2026-12-25");
    // Untouched Bulbasaur MUST receive the newer cloud update (5 reps).
    expect(findCard(saved!.cards, "1").state.reps).toBe(5);
    expect(findCard(saved!.cards, "1").state.lastReview).toBe("2026-12-25");
  });

  it("preserves a local grade saved during an incremental pull that returns zero cloud rows", async () => {
    const initialCards = buildSession(SEED, [], new Date("2026-12-25T10:00:00Z"));
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    saveSyncStatus({
      ...loadSyncStatus(),
      lastPullAt: "2026-12-24T12:00:00.000Z",
      ownerUserId: "user-1",
    });

    const gate = deferred<CloudRow[]>();
    const client = makeFakeClient({ cardRows: () => gate.promise });

    const pullPromise = pullAndMerge(client, "user-1");
    await new Promise((r) => setTimeout(r, 10));

    const gradedCards = initialCards.map((c) =>
      c.cardType === "name" && c.subjectKey === "4"
        ? {
            ...c,
            state: {
              ...c.state,
              reps: 3,
              firstSeen: "2026-12-25",
              lastReview: "2026-12-25",
              fsrsState: "review" as const,
            },
          }
        : c,
    );
    await saveSession({ cards: gradedCards, limits: DEFAULT_LIMITS });

    gate.resolve([]);
    expect(await pullPromise).toBe("ok");

    const saved = await loadSession();
    expect(findCard(saved!.cards, "4").state.reps).toBe(3);
  });

  it("preserves a local grade saved during a cold-load pull and does not fire SYNC_PULL_APPLIED_EVENT", async () => {
    // Device starts with no saved session at all (null).
    const gate = deferred<CloudRow[]>();
    const client = makeFakeClient({ cardRows: () => gate.promise });

    const pullPromise = pullAndMerge(client, "user-1");
    await new Promise((r) => setTimeout(r, 10));

    // ReviewSession mounts and user grades Charmander before the pull finishes.
    const localCards = buildSession(SEED, [], new Date("2026-12-25T10:00:00Z")).map((c) =>
      c.cardType === "name" && c.subjectKey === "4"
        ? {
            ...c,
            state: {
              ...c.state,
              reps: 1,
              stability: 4,
              difficulty: 5,
              scheduledDays: 4,
              fsrsState: "review" as const,
              firstSeen: "2026-12-25",
              lastReview: "2026-12-25",
              dueDate: "2026-12-29",
            },
          }
        : c,
    );
    await saveSession({ cards: localCards, limits: DEFAULT_LIMITS });

    gate.resolve([
      makeCloudRow("1", {
        reps: 4,
        last_review: "2026-12-24",
        updated_at: "2026-12-24T15:00:00.000Z",
      }),
    ]);

    expect(await pullPromise).toBe("ok");

    const saved = await loadSession();
    expect(findCard(saved!.cards, "4").state.reps).toBe(1);
    expect(findCard(saved!.cards, "1").state.reps).toBe(4);
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);
  });

  it("preserves a clock-skewed graduated grade and an in-step learning grade made while pull is in flight", async () => {
    const initialCards = buildSession(SEED, [], new Date("2026-12-24T23:55:00Z")).map((c) => {
      if (c.cardType === "name" && c.subjectKey === "4") {
        return {
          ...c,
          state: {
            ...c.state,
            reps: 2,
            stability: 5,
            difficulty: 5,
            scheduledDays: 5,
            fsrsState: "review" as const,
            firstSeen: "2026-12-01",
            lastReview: "2026-12-20",
            dueDate: "2026-12-24",
          },
        };
      }
      return c;
    });
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    // Server UTC clock is already on Dec 25, while this device's UTC clock is still Dec 24.
    saveSyncStatus({
      ...loadSyncStatus(),
      lastPullAt: "2026-12-25T00:05:00.000Z",
      ownerUserId: "user-1",
    });

    const gate = deferred<CloudRow[]>();
    const client = makeFakeClient({ cardRows: () => gate.promise });

    const pullPromise = pullAndMerge(client, "user-1");
    await new Promise((r) => setTimeout(r, 10));

    // User grades Charmander (reps 2 -> 3 with device date 2026-12-24 < pullDate 2026-12-25)
    // AND taps new Squirtle (enters learning step 0: firstSeen set, lastReview null).
    const gradedCards = initialCards.map((c) => {
      if (c.cardType === "name" && c.subjectKey === "4") {
        return {
          ...c,
          state: {
            ...c.state,
            reps: 3,
            stability: 12,
            scheduledDays: 12,
            lastReview: "2026-12-24",
            dueDate: "2027-01-05",
          },
        };
      }
      if (c.cardType === "name" && c.subjectKey === "5") {
        return {
          ...c,
          state: {
            ...c.state,
            firstSeen: "2026-12-24",
            lastReview: null,
            learningStep: 0,
            stepStartedAt: Date.parse("2026-12-24T23:56:00Z"),
          },
        };
      }
      return c;
    });
    await saveSession({ cards: gradedCards, limits: DEFAULT_LIMITS });

    // Cloud returns stale rows whose updated_at is AFTER lastPullAt (00:06 > 00:05),
    // plus a real cloud update on untouched Bulbasaur (subject 1).
    gate.resolve([
      makeCloudRow("4", {
        reps: 2,
        last_review: "2026-12-20",
        updated_at: "2026-12-25T00:06:00.000Z",
      }),
      makeCloudRow("5", {
        reps: 0,
        first_seen: null,
        last_review: null,
        fsrs_state: "new",
        updated_at: "2026-12-25T00:06:00.000Z",
      }),
      makeCloudRow("1", {
        reps: 6,
        last_review: "2026-12-24",
        updated_at: "2026-12-25T00:06:00.000Z",
      }),
    ]);

    expect(await pullPromise).toBe("ok");

    const saved = await loadSession();
    expect(findCard(saved!.cards, "4").state.reps).toBe(3);
    expect(findCard(saved!.cards, "5").state.firstSeen).toBe("2026-12-24");
    expect(findCard(saved!.cards, "5").state.learningStep).toBe(0);
    expect(findCard(saved!.cards, "1").state.reps).toBe(6);
  });

  it("preserves a post-reset grade saved while the tombstone full re-fetch is in flight", async () => {
    const initialCards = buildSession(SEED, [], new Date("2026-12-25T10:00:00Z"));
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    saveSyncStatus({
      ...loadSyncStatus(),
      lastPullAt: "2026-12-24T12:00:00.000Z",
      lastSeenResetAt: "2026-12-01T00:00:00.000Z",
      ownerUserId: "user-1",
    });

    const refetchGate = deferred<CloudRow[]>();
    const client = makeFakeClient({
      cardRows: (callIndex) => (callIndex === 1 ? Promise.resolve([]) : refetchGate.promise),
      settingsRow: async () => ({
        settings: null,
        updated_at: null,
        last_reset_at: "2026-12-25T08:00:00.000Z",
        timezone: null,
        date_format: null,
        push_notification_hour: null,
      }),
    });

    const pullPromise = pullAndMerge(client, "user-1");
    // Wait until tombstone clearLocalProgress has run and full re-fetch is in flight.
    await new Promise((r) => setTimeout(r, 20));

    // User grades Charmander after the reset while the full re-fetch is still pending.
    const postResetCards = buildSession(SEED, [], new Date("2026-12-25T10:05:00Z")).map((c) =>
      c.cardType === "name" && c.subjectKey === "4"
        ? {
            ...c,
            state: {
              ...c.state,
              reps: 1,
              stability: 3,
              scheduledDays: 3,
              fsrsState: "review" as const,
              firstSeen: "2026-12-25",
              lastReview: "2026-12-25",
              dueDate: "2026-12-28",
            },
          }
        : c,
    );
    await saveSession({ cards: postResetCards, limits: DEFAULT_LIMITS });

    refetchGate.resolve([
      makeCloudRow("1", {
        reps: 2,
        first_seen: "2026-12-25",
        last_review: "2026-12-25",
        updated_at: "2026-12-25T09:00:00.000Z",
      }),
    ]);

    expect(await pullPromise).toBe("ok");

    const saved = await loadSession();
    expect(findCard(saved!.cards, "4").state.reps).toBe(1);
    expect(findCard(saved!.cards, "1").state.reps).toBe(2);
  });

  it("satisfies in-flight grade preservation and untouched-card cloud convergence across seeded interleavings", async () => {
    const ANCHOR = "2026-12-25";
    const rng = createRng(2481);

    for (let iteration = 0; iteration < 40; iteration++) {
      const hasPrevPull = rng.bool(0.75);
      const lastPullAt = hasPrevPull
        ? `${addDaysToIsoDate(ANCHOR, rng.int(-3, 0))}T${String(rng.int(0, 23)).padStart(2, "0")}:05:00.000Z`
        : null;

      const base = buildSession(SEED, [], new Date(`${ANCHOR}T12:00:00Z`)).map((c) => {
        if (rng.bool(0.5)) {
          const firstSeen = addDaysToIsoDate(ANCHOR, rng.int(-20, -5));
          const lastReview = addDaysToIsoDate(firstSeen, rng.int(0, 4));
          return {
            ...c,
            state: {
              ...c.state,
              reps: rng.int(1, 5),
              stability: 2 + rng.int(1, 15),
              difficulty: 1 + rng.int(1, 8),
              scheduledDays: 1 + rng.int(1, 15),
              fsrsState: "review" as const,
              firstSeen,
              lastReview,
              dueDate: addDaysToIsoDate(lastReview, 5),
            },
          };
        }
        return c;
      });

      const gradedIds = new Set<string>();
      const postGrade = base.map((c) => {
        if (c.cardType === "name" && rng.bool(0.4)) {
          gradedIds.add(c.subjectKey);
          const inStep = c.state.lastReview === null && rng.bool(0.35);
          const gradeDay = addDaysToIsoDate(ANCHOR, rng.pick([-1, 0]));
          if (inStep) {
            return {
              ...c,
              state: {
                ...c.state,
                firstSeen: gradeDay,
                lastReview: null,
                learningStep: 0,
                stepStartedAt: Date.parse(`${gradeDay}T12:00:00Z`),
              },
            };
          }
          return {
            ...c,
            state: {
              ...c.state,
              reps: c.state.reps + 1,
              stability: c.state.stability + 5,
              scheduledDays: c.state.scheduledDays + 5,
              fsrsState: "review" as const,
              firstSeen: c.state.firstSeen ?? gradeDay,
              lastReview: gradeDay,
              dueDate: addDaysToIsoDate(gradeDay, 10),
            },
          };
        }
        return c;
      });

      const cloudRows: CloudRow[] = [];
      for (const p of SEED) {
        if (!rng.bool(0.7)) continue;
        const updatedAt = `${addDaysToIsoDate(ANCHOR, rng.int(-4, 0))}T${String(rng.int(0, 23)).padStart(2, "0")}:30:00.000Z`;
        cloudRows.push(
          makeCloudRow(String(p.id), {
            reps: rng.int(1, 12),
            stability: 5 + rng.int(1, 30),
            scheduled_days: 5 + rng.int(1, 30),
            first_seen: "2026-12-01",
            last_review: addDaysToIsoDate(ANCHOR, rng.int(-4, 0)),
            updated_at: updatedAt,
          }),
        );
      }

      const startEmpty = rng.bool(0.2);

      await resetIdb();
      const storage = makeStorageMock();
      vi.stubGlobal("localStorage", storage.api);
      vi.stubGlobal("window", {
        indexedDB: globalThis.indexedDB,
        localStorage: storage.api,
        dispatchEvent: () => true,
      });

      if (!startEmpty) {
        await saveSession({ cards: base, limits: DEFAULT_LIMITS });
      }
      saveSyncStatus({
        ...loadSyncStatus(),
        lastPullAt: startEmpty ? null : lastPullAt,
        ownerUserId: "user-1",
      });

      const gate = deferred<CloudRow[]>();
      const client = makeFakeClient({ cardRows: () => gate.promise });

      const pullPromise = pullAndMerge(client, "user-1");
      await new Promise((r) => setTimeout(r, 0));

      // Interleave local grades while the pull is suspended.
      await saveSession({ cards: postGrade, limits: DEFAULT_LIMITS });

      gate.resolve(cloudRows);
      expect(await pullPromise).toBe("ok");

      const saved = await loadSession();
      expect(saved).not.toBeNull();

      const effectiveLastPullAt = startEmpty ? null : lastPullAt;
      const cloudByKey = new Map(cloudRows.map((r) => [r.subject_key, r]));

      for (const afterCard of postGrade) {
        if (afterCard.cardType !== "name") continue;
        const resultCard = findCard(saved!.cards, afterCard.subjectKey);
        const cloudRow = cloudByKey.get(afterCard.subjectKey);

        if (gradedIds.has(afterCard.subjectKey)) {
          // Invariant 1: Every card graded while pull was in flight keeps its post-grade state.
          expect(resultCard.state.reps, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.reps);
          expect(resultCard.state.lastReview, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.lastReview);
          expect(resultCard.state.firstSeen, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.firstSeen);
          expect(resultCard.state.learningStep, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.learningStep);
          continue;
        }

        // Invariant 2: Untouched cards follow the exact per-card cloud merge rule.
        if (!cloudRow) {
          expect(resultCard.state.reps, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.reps);
        } else if (effectiveLastPullAt === null) {
          if (afterCard.state.lastReview === null && afterCard.state.firstSeen === null) {
            expect(resultCard.state.reps, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(cloudRow.reps);
          } else {
            expect(resultCard.state.reps, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.reps);
          }
        } else {
          const pullDate = effectiveLastPullAt.slice(0, 10);
          const localReviewedOnOrAfter =
            afterCard.state.lastReview !== null && afterCard.state.lastReview >= pullDate;
          const cloudNewer =
            !cloudRow.updated_at || Date.parse(cloudRow.updated_at) > Date.parse(effectiveLastPullAt);
          if (!localReviewedOnOrAfter && cloudNewer) {
            expect(resultCard.state.reps, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(cloudRow.reps);
          } else {
            expect(resultCard.state.reps, `iter=${iteration} key=${afterCard.subjectKey}`).toBe(afterCard.state.reps);
          }
        }
      }
    }
  });

  it("aborts incremental pull without hiding cards, writing stale localStorage, or advancing cursor on a transient transactional IDB read failure after an IDB-only grade, then recovers on the next pull", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const initialCards = buildSession(SEED, EVO_SEED).map((c) => {
      if (c.cardType === "name" && c.subjectKey === String(SEED[0].id)) {
        return {
          ...c,
          state: { ...c.state, reps: 3, stability: 12, firstSeen: "2026-12-01", lastReview: "2026-12-19" },
        };
      }
      if (c.cardType === "name" && c.subjectKey === String(SEED[1].id)) {
        return {
          ...c,
          state: { ...c.state, reps: 2, stability: 8, firstSeen: "2026-12-01", lastReview: "2026-12-18" },
        };
      }
      return c;
    });
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    const prevCursor = "2026-12-20T10:00:00.000Z";
    saveSyncStatus({ ...loadSyncStatus(), lastPullAt: prevCursor, ownerUserId: "user-1" });

    // Confirm baseline is IDB-only (localStorage has no session key).
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();

    const gate = deferred<CloudRow[]>();
    const cloudDelta = [
      makeCloudRow(String(SEED[2].id), {
        reps: 5,
        stability: 22,
        last_review: "2026-12-25",
        updated_at: "2026-12-25T12:00:00.000Z",
      }),
    ];
    const client = makeFakeClient({
      cardRows: (call) => (call === 1 ? gate.promise : Promise.resolve(cloudDelta)),
    });

    const pullPromise = pullAndMerge(client, "user-1");
    await new Promise((r) => setTimeout(r, 0));

    // User grades card 0 while the incremental pull is in flight (IDB-only write).
    const postGradeCards = initialCards.map((c) =>
      c.cardType === "name" && c.subjectKey === String(SEED[0].id)
        ? {
            ...c,
            state: { ...c.state, reps: 4, stability: 18, lastReview: "2026-12-25" },
          }
        : c,
    );
    await saveSession({ cards: postGradeCards, limits: DEFAULT_LIMITS });
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();

    // Inject a single transient IDB read failure right before mergeSessionAtomic runs.
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(() => {
      throw new DOMException("transient tx read failure", "AbortError");
    });

    gate.resolve(cloudDelta);
    expect(await pullPromise).toBe("error");

    // Must not advance cursor, must not write stale localStorage, and must not fire cold-load reload.
    expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);

    // Existing cards and the in-flight IDB-only grade must all remain intact in IDB.
    const afterAbort = await loadSession();
    expect(afterAbort).not.toBeNull();
    expect(findCard(afterAbort!.cards, String(SEED[0].id)).state.reps).toBe(4);
    expect(findCard(afterAbort!.cards, String(SEED[1].id)).state.reps).toBe(2);
    expect(findCard(afterAbort!.cards, String(SEED[2].id)).state.reps).toBe(0);

    // Next pull after the transient failure clears must succeed, keep card 0 & 1, apply card 2, and advance cursor.
    expect(await pullAndMerge(client, "user-1")).toBe("ok");
    expect(loadSyncStatus().lastPullAt).toBe("2026-12-25T12:00:00.000Z");
    const afterRecovery = await loadSession();
    expect(afterRecovery).not.toBeNull();
    expect(findCard(afterRecovery!.cards, String(SEED[0].id)).state.reps).toBe(4);
    expect(findCard(afterRecovery!.cards, String(SEED[1].id)).state.reps).toBe(2);
    expect(findCard(afterRecovery!.cards, String(SEED[2].id)).state.reps).toBe(5);
    warn.mockRestore();
  });

  async function startSuspendedIncrementalPull(options?: { localStorageOnly?: boolean }) {
    const initialCards = buildSession(SEED, EVO_SEED).map((c) =>
      c.cardType === "name" && c.subjectKey === String(SEED[0].id)
        ? { ...c, state: { ...c.state, reps: 3, stability: 12, firstSeen: "2026-12-01", lastReview: "2026-12-19" } }
        : c,
    );
    if (options?.localStorageOnly) {
      vi.stubGlobal("indexedDB", undefined);
    }
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    const prevCursor = "2026-12-20T10:00:00.000Z";
    saveSyncStatus({ ...loadSyncStatus(), lastPullAt: prevCursor, ownerUserId: "user-1" });

    const gate = deferred<CloudRow[]>();
    const cloudDelta = [
      makeCloudRow(String(SEED[2].id), {
        reps: 5,
        stability: 22,
        last_review: "2026-12-25",
        updated_at: "2026-12-25T12:00:00.000Z",
      }),
    ];
    const client = makeFakeClient({ cardRows: () => gate.promise });
    const pullPromise = pullAndMerge(client, "user-1");
    await new Promise((r) => setTimeout(r, 0));
    return { prevCursor, gate, cloudDelta, pullPromise };
  }

  it("fails closed on malformed JSON in IDB during an incremental pull without overwriting progress or advancing cursor", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { prevCursor, gate, cloudDelta, pullPromise } = await startSuspendedIncrementalPull();

    // Corrupt the stored IDB session JSON while the incremental pull is in flight.
    const corruptRaw = '{"cards":[{"corrupt":';
    const db = await openAppDb();
    await db.put(STORE_KV, corruptRaw, "poke-memory:review-session:v1");

    gate.resolve(cloudDelta);
    expect(await pullPromise).toBe("error");

    // Must preserve the raw stored record untouched and must NOT advance the cursor.
    expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
    expect(await db.get(STORE_KV, "poke-memory:review-session:v1")).toBe(corruptRaw);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);
    warn.mockRestore();
  });

  it("fails closed on stored undefined in IDB during an incremental pull without overwriting storage or advancing cursor", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { prevCursor, gate, cloudDelta, pullPromise } = await startSuspendedIncrementalPull();

    // Store an explicit undefined value under the session key (count === 1, get === undefined).
    const db = await openAppDb();
    await db.put(STORE_KV, undefined, "poke-memory:review-session:v1");

    gate.resolve(cloudDelta);
    expect(await pullPromise).toBe("error");

    expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
    expect(await db.count(STORE_KV, "poke-memory:review-session:v1")).toBe(1);
    expect(await db.get(STORE_KV, "poke-memory:review-session:v1")).toBeUndefined();
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);
    warn.mockRestore();
  });

  it.each([
    ["stored undefined", undefined],
    ["malformed JSON", '{"cards":[{"corrupt":'],
  ] as const)(
    "fails closed after idbTurnOff when IDB holds %s during an incremental pull without writing localStorage or advancing cursor",
    async (_label, corruptValue) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { prevCursor, gate, cloudDelta, pullPromise } = await startSuspendedIncrementalPull();
      const setItemSpy = vi.spyOn(window.localStorage, "setItem");

      const db = await openAppDb();
      await db.put(STORE_KV, corruptValue, "poke-memory:review-session:v1");
      idbTurnOff("poke-memory:review-session:v1");

      gate.resolve(cloudDelta);
      expect(await pullPromise).toBe("error");

      expect(
        setItemSpy.mock.calls.some(([key]) => key === "poke-memory:review-session:v1"),
      ).toBe(false);
      expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
      expect(await db.count(STORE_KV, "poke-memory:review-session:v1")).toBe(1);
      expect(await db.get(STORE_KV, "poke-memory:review-session:v1")).toEqual(corruptValue);
      expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
      expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);
      setItemSpy.mockRestore();
      warn.mockRestore();
    },
  );

  it.each([
    ["stored undefined", undefined],
    ["malformed JSON", '{"cards":[{"corrupt":'],
  ] as const)(
    "aborts pullAndMerge before writing or advancing cursor when idbTurnOff is already active and IDB holds %s",
    async (_label, corruptValue) => {
      const prevCursor = "2026-12-20T10:00:00.000Z";
      saveSyncStatus({ ...loadSyncStatus(), lastPullAt: prevCursor, ownerUserId: "user-1" });
      const db = await openAppDb();
      await db.put(STORE_KV, corruptValue, "poke-memory:review-session:v1");
      idbTurnOff("poke-memory:review-session:v1");

      const setItemSpy = vi.spyOn(window.localStorage, "setItem");
      const client = makeFakeClient({
        cardRows: () =>
          Promise.resolve([
            makeCloudRow(String(SEED[2].id), {
              reps: 5,
              stability: 22,
              last_review: "2026-12-25",
              updated_at: "2026-12-25T12:00:00.000Z",
            }),
          ]),
      });

      expect(await pullAndMerge(client, "user-1")).toBe("error");
      expect(
        setItemSpy.mock.calls.some(([key]) => key === "poke-memory:review-session:v1"),
      ).toBe(false);
      expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
      expect(await db.count(STORE_KV, "poke-memory:review-session:v1")).toBe(1);
      expect(await db.get(STORE_KV, "poke-memory:review-session:v1")).toEqual(corruptValue);
      expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
      setItemSpy.mockRestore();
    },
  );

  it("fails closed when localStorage.getItem throws during an incremental pull without overwriting progress or advancing cursor", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { prevCursor, gate, cloudDelta, pullPromise } = await startSuspendedIncrementalPull({
      localStorageOnly: true,
    });
    const rawBefore = window.localStorage.getItem("poke-memory:review-session:v1");
    expect(rawBefore).not.toBeNull();

    // Make subsequent reads of the session key in localStorage throw.
    const origGetItem = window.localStorage.getItem.bind(window.localStorage);
    const getSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation((key: string) => {
      if (key === "poke-memory:review-session:v1") {
        throw new DOMException("blocked", "SecurityError");
      }
      return origGetItem(key);
    });

    gate.resolve(cloudDelta);
    expect(await pullPromise).toBe("error");

    getSpy.mockRestore();
    expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBe(rawBefore);
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);
    warn.mockRestore();
  });

  it("fails closed on a one-shot localStorage.getItem throw during an incremental pull without writing, resetting reps, or advancing cursor", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { prevCursor, gate, cloudDelta, pullPromise } = await startSuspendedIncrementalPull({
      localStorageOnly: true,
    });
    const rawBefore = window.localStorage.getItem("poke-memory:review-session:v1");
    expect(rawBefore).not.toBeNull();

    // Only the FIRST read of the session key throws; any subsequent read succeeds.
    // Using one strict fallback snapshot for both coverage and merge ensures the
    // first failure aborts instead of merging against null and resetting reps 3 -> 0.
    const origGetItem = window.localStorage.getItem.bind(window.localStorage);
    const setItemSpy = vi.spyOn(window.localStorage, "setItem");
    let threwOnce = false;
    const getSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation((key: string) => {
      if (key === "poke-memory:review-session:v1" && !threwOnce) {
        threwOnce = true;
        throw new DOMException("transient blocked read", "SecurityError");
      }
      return origGetItem(key);
    });

    gate.resolve(cloudDelta);
    expect(await pullPromise).toBe("error");

    getSpy.mockRestore();
    expect(threwOnce).toBe(true);
    expect(
      setItemSpy.mock.calls.some(([key]) => key === "poke-memory:review-session:v1"),
    ).toBe(false);
    expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBe(rawBefore);
    const afterAbort = await loadSession();
    expect(afterAbort).not.toBeNull();
    expect(findCard(afterAbort!.cards, String(SEED[0].id)).state.reps).toBe(3);
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);
    setItemSpy.mockRestore();
    warn.mockRestore();
  });

  it("aborts incremental pull without disabling IDB, hiding cards, or advancing cursor on an actual indexedDB.open rejection, then recovers", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const initialCards = buildSession(SEED, EVO_SEED).map((c) =>
      c.cardType === "name" && c.subjectKey === String(SEED[0].id)
        ? { ...c, state: { ...c.state, reps: 3, stability: 12, firstSeen: "2026-12-01", lastReview: "2026-12-19" } }
        : c,
    );
    await saveSession({ cards: initialCards, limits: DEFAULT_LIMITS });
    const prevCursor = "2026-12-20T10:00:00.000Z";
    saveSyncStatus({ ...loadSyncStatus(), lastPullAt: prevCursor, ownerUserId: "user-1" });

    const gate = deferred<CloudRow[]>();
    const cloudDelta = [
      makeCloudRow(String(SEED[2].id), {
        reps: 6,
        stability: 24,
        last_review: "2026-12-26",
        updated_at: "2026-12-26T12:00:00.000Z",
      }),
    ];
    const client = makeFakeClient({
      cardRows: (call) => (call === 1 ? gate.promise : Promise.resolve(cloudDelta)),
    });

    const pullPromise = pullAndMerge(client, "user-1");
    await new Promise((r) => setTimeout(r, 0));

    // Save an in-flight IDB-only grade, then close the cached connection (simulating
    // a blocking versionchange close) and fail the next actual indexedDB.open() call.
    const gradedCards = initialCards.map((c) =>
      c.cardType === "name" && c.subjectKey === String(SEED[0].id)
        ? { ...c, state: { ...c.state, reps: 4, stability: 18, lastReview: "2026-12-25" } }
        : c,
    );
    await saveSession({ cards: gradedCards, limits: DEFAULT_LIMITS });
    await __resetForTests();

    const origOpen = indexedDB.open.bind(indexedDB);
    // Opening the existing v2 database at v1 produces a real async
    // IDBOpenDBRequest VersionError rejection through openAppDb() (db.ts:77).
    vi.spyOn(indexedDB, "open").mockImplementationOnce((name) => origOpen(name, 1));

    gate.resolve(cloudDelta);
    expect(await pullPromise).toBe("error");

    expect(isIdbAvailable("poke-memory:review-session:v1")).toBe(true);
    expect(loadSyncStatus().lastPullAt).toBe(prevCursor);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    expect(dispatched.some((e) => e.type === SYNC_PULL_APPLIED_EVENT)).toBe(false);

    // Intact IDB-only progress must remain readable and the next pull must recover cleanly.
    const intact = await loadSession();
    expect(intact).not.toBeNull();
    expect(findCard(intact!.cards, String(SEED[0].id)).state.reps).toBe(4);

    expect(await pullAndMerge(client, "user-1")).toBe("ok");
    expect(loadSyncStatus().lastPullAt).toBe("2026-12-26T12:00:00.000Z");
    const recovered = await loadSession();
    expect(findCard(recovered!.cards, String(SEED[0].id)).state.reps).toBe(4);
    expect(findCard(recovered!.cards, String(SEED[2].id)).state.reps).toBe(6);
    warn.mockRestore();
  });
});
