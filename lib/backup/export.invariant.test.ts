/**
 * Real-IndexedDB regression tests and deterministic seeded invariant tests for
 * backup export read safety (#2474).
 *
 * Uses fake-indexeddb (installed by vitest.setup.node.ts) with real
 * lib/review/persistence and lib/idb/db - no persistence mocks.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { exportProgress } from "./io";
import type { BackupFile } from "./schema";
import { isBackupFile } from "./schema";
import {
  loadSession,
  readSessionForExport,
  resolveSessionForExport,
  saveSession,
  type ExportSessionReadInput,
  type SavedSession,
} from "@/lib/review/persistence";
import { DEFAULT_LIMITS, type NameReviewCard } from "@/lib/review/session";
import { initialReviewState } from "@/lib/srs/scheduler";
import { __resetForTests, isIdbAvailable, openAppDb, STORE_KV } from "@/lib/idb/db";
import { KEY_REVIEW_SESSION } from "@/lib/storage/keys";

const NOW = new Date("2026-05-11T12:00:00Z");

function makeReviewedCard(
  id: number,
  reps: number,
  lastReview: string | null = "2026-05-10",
  lapses = 0,
): NameReviewCard {
  const base = initialReviewState(NOW);
  const reviewed = reps > 0 || lapses > 0;
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Pokemon-${id}`,
    cardType: "name",
    subjectKey: String(id),
    locale: "en",
    name: `pokemon-${id}`,
    spriteUrl: `/sprites/pokemon/${id}.png`,
    types: ["grass"],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "Test",
    flavorTexts: [],
    evolutionChain: [],
    height: 7,
    weight: 69,
    baseExperience: 64,
    genus: "Seed Pokémon",
    generation: "generation-i",
    captureRate: 45,
    baseHappiness: 50,
    growthRate: "medium-slow",
    habitat: "grassland",
    genderRate: 1,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    state: {
      ...base,
      reps,
      lapses,
      stability: reviewed ? 5 : 0,
      difficulty: reviewed ? 5 : 0,
      fsrsState: reviewed ? "review" : "new",
      firstSeen: reviewed ? (lastReview ?? "2026-05-01") : null,
      lastReview: reviewed ? lastReview : null,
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

function failReads(key: string, times = Infinity) {
  const real = IDBObjectStore.prototype.get;
  let left = times;
  return vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
    if (k === key && left-- > 0) throw new DOMException("read failed", "UnknownError");
    return real.call(this, k);
  });
}

describe("exportProgress - failed read safety (#2474, real fake-indexeddb)", () => {
  let lsStore: Map<string, string>;
  let capturedBlob: Blob | undefined;
  let anchorClick: ReturnType<typeof vi.fn>;
  let createObjectUrlSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await resetIdb();
    lsStore = new Map();
    capturedBlob = undefined;
    anchorClick = vi.fn();
    createObjectUrlSpy = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return "blob:mock";
    });

    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: (k: string) => lsStore.get(k) ?? null,
        setItem: (k: string, v: string) => { lsStore.set(k, v); },
        removeItem: (k: string) => { lsStore.delete(k); },
      },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
    vi.stubGlobal("document", {
      createElement: () => ({ href: "", download: "", click: anchorClick }),
    });
    vi.stubGlobal("URL", {
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("retries and exports both saved cards after one transient IndexedDB read failure", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 3), makeReviewedCard(4, 2)],
      limits: DEFAULT_LIMITS,
    });

    failReads(KEY_REVIEW_SESSION, 1);
    const result = await exportProgress();

    expect(anchorClick).toHaveBeenCalledOnce();
    expect(capturedBlob).toBeDefined();
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(isBackupFile(parsed)).toBe(true);
    expect(parsed.cards).toHaveLength(2);
    expect(parsed.cards.map((c) => c.id).sort((a, b) => a - b)).toEqual([1, 4]);
    expect(result).toEqual({ ok: true });
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);
  });

  it("downloads nothing, returns read-failed, and keeps IndexedDB enabled when reads fail persistently", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 3), makeReviewedCard(4, 2)],
      limits: DEFAULT_LIMITS,
    });

    failReads(KEY_REVIEW_SESSION, Infinity);
    const result = await exportProgress();

    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(capturedBlob).toBeUndefined();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    // Export is strictly read-only and must not poison the open page's IDB flag.
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);
  });

  it("exports the saved IndexedDB cards even after an earlier IndexedDB failure turned it off on the page", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 3), makeReviewedCard(4, 2)],
      limits: DEFAULT_LIMITS,
    });

    // Simulate an earlier failed read on this page (#2236): flips offKeys for session.
    const spy = failReads(KEY_REVIEW_SESSION, 1);
    expect(await loadSession()).toBeNull();
    spy.mockRestore();

    const result = await exportProgress();
    expect(anchorClick).toHaveBeenCalledOnce();
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards).toHaveLength(2);
    expect(result).toEqual({ ok: true });
  });

  it("exports the saved IndexedDB cards when an earlier failure left a fresh unreviewed stand-in session in localStorage", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 4), makeReviewedCard(4, 2)],
      limits: DEFAULT_LIMITS,
    });

    const spy = failReads(KEY_REVIEW_SESSION, 1);
    expect(await loadSession()).toBeNull();
    spy.mockRestore();
    await saveSession({
      cards: [makeReviewedCard(1, 0), makeReviewedCard(4, 0)],
      limits: DEFAULT_LIMITS,
    });

    const result = await exportProgress();
    expect(result).toEqual({ ok: true });
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards.map((c) => c.state.reps).sort((a, b) => a - b)).toEqual([2, 4]);
  });

  it("downloads nothing when an earlier failure split reviewed progress between IndexedDB and localStorage", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 5), makeReviewedCard(4, 0)],
      limits: DEFAULT_LIMITS,
    });

    // Earlier read fails -> page falls back to localStorage and grades a different card.
    const spy = failReads(KEY_REVIEW_SESSION, 1);
    expect(await loadSession()).toBeNull();
    spy.mockRestore();
    await saveSession({
      cards: [makeReviewedCard(1, 0), makeReviewedCard(4, 2)],
      limits: DEFAULT_LIMITS,
    });

    const result = await exportProgress();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(capturedBlob).toBeUndefined();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
  });

  it("exports the newer localStorage copy when it covers every reviewed card in IndexedDB", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 2, "2026-05-09")],
      limits: DEFAULT_LIMITS,
    });

    // Earlier failure turns IDB off; subsequent grade lands in localStorage with higher reps.
    const spy = failReads(KEY_REVIEW_SESSION, 1);
    expect(await loadSession()).toBeNull();
    spy.mockRestore();
    await saveSession({
      cards: [makeReviewedCard(1, 3, "2026-05-10")],
      limits: DEFAULT_LIMITS,
    });

    const result = await exportProgress();
    expect(result).toEqual({ ok: true });
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0].state.reps).toBe(3);
  });

  it("exports reviewed localStorage cards after reload when IndexedDB is enabled and holds an empty [] session (#2474)", async () => {
    // Reproduces post-reload state: IDB holds [] while localStorage holds a reviewed card.
    const db = await openAppDb();
    await db.put(STORE_KV, JSON.stringify({ cards: [], limits: DEFAULT_LIMITS }), KEY_REVIEW_SESSION);
    lsStore.set(
      KEY_REVIEW_SESSION,
      JSON.stringify({ cards: [makeReviewedCard(1, 3, "2026-05-10")], limits: DEFAULT_LIMITS }),
    );
    await __resetForTests();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    const result = await exportProgress();
    expect(result).toEqual({ ok: true });
    expect(anchorClick).toHaveBeenCalledOnce();
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0].id).toBe(1);
    expect(parsed.cards[0].state.reps).toBe(3);
  });

  it("exports newer localStorage cards and fails closed on split-brain even when IndexedDB is enabled after reload (#2474)", async () => {
    // 1. Newer localStorage covering older IDB while IDB is enabled.
    const db = await openAppDb();
    await db.put(
      STORE_KV,
      JSON.stringify({ cards: [makeReviewedCard(1, 2, "2026-05-09")], limits: DEFAULT_LIMITS }),
      KEY_REVIEW_SESSION,
    );
    lsStore.set(
      KEY_REVIEW_SESSION,
      JSON.stringify({ cards: [makeReviewedCard(1, 4, "2026-05-10")], limits: DEFAULT_LIMITS }),
    );
    await __resetForTests();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    const covered = await exportProgress();
    expect(covered).toEqual({ ok: true });
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards[0].state.reps).toBe(4);

    // 2. Diverged split-brain while IDB is enabled fails closed without downloading.
    capturedBlob = undefined;
    anchorClick.mockClear();
    const db2 = await openAppDb();
    await db2.put(
      STORE_KV,
      JSON.stringify({ cards: [makeReviewedCard(1, 5), makeReviewedCard(4, 0)], limits: DEFAULT_LIMITS }),
      KEY_REVIEW_SESSION,
    );
    lsStore.set(
      KEY_REVIEW_SESSION,
      JSON.stringify({ cards: [makeReviewedCard(1, 0), makeReviewedCard(4, 2)], limits: DEFAULT_LIMITS }),
    );
    await __resetForTests();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    const diverged = await exportProgress();
    expect(diverged).toEqual({ ok: false, reason: "read-failed" });
    expect(anchorClick).not.toHaveBeenCalled();
    expect(capturedBlob).toBeUndefined();
  });

  it("preserves authoritative IndexedDB limits (maxNewPerDay: 17) when enabled IDB has empty cards and legacy localStorage holds [] (#2474)", async () => {
    const customLimits = {
      ...DEFAULT_LIMITS,
      name: { ...DEFAULT_LIMITS.name, maxNewPerDay: 17 },
    };
    const db = await openAppDb();
    await db.put(
      STORE_KV,
      JSON.stringify({ cards: [], limits: customLimits }),
      KEY_REVIEW_SESSION,
    );
    await __resetForTests();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    // Baseline without localStorage: exports 17.
    const withoutLs = await exportProgress();
    expect(withoutLs).toEqual({ ok: true });
    const parsedWithoutLs = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsedWithoutLs.limits.name.maxNewPerDay).toBe(17);

    // With legacy localStorage "[]" alongside enabled IDB: must STILL export 17, not 10.
    capturedBlob = undefined;
    anchorClick.mockClear();
    lsStore.set(KEY_REVIEW_SESSION, "[]");

    const withLegacyLs = await exportProgress();
    expect(withLegacyLs).toEqual({ ok: true });
    expect(anchorClick).toHaveBeenCalledOnce();
    const parsedWithLegacyLs = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsedWithLegacyLs.cards).toEqual([]);
    expect(parsedWithLegacyLs.limits.name.maxNewPerDay).toBe(17);
  });

  it("favours authoritative IndexedDB limits on mutual reviewed-card coverage when IDB is enabled, and localStorage limits when IDB is disabled on the page (#2474)", async () => {
    const customLimits = {
      ...DEFAULT_LIMITS,
      name: { ...DEFAULT_LIMITS.name, maxNewPerDay: 17 },
    };

    // 1. Enabled IDB + matching reviewed cards in LS with stale DEFAULT_LIMITS (10): IDB limits (17) win.
    const db = await openAppDb();
    await db.put(
      STORE_KV,
      JSON.stringify({ cards: [makeReviewedCard(1, 3, "2026-05-10")], limits: customLimits }),
      KEY_REVIEW_SESSION,
    );
    lsStore.set(
      KEY_REVIEW_SESSION,
      JSON.stringify({ cards: [makeReviewedCard(1, 3, "2026-05-10")], limits: DEFAULT_LIMITS }),
    );
    await __resetForTests();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    const enabledRes = await exportProgress();
    expect(enabledRes).toEqual({ ok: true });
    const enabledParsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(enabledParsed.cards[0].state.reps).toBe(3);
    expect(enabledParsed.limits.name.maxNewPerDay).toBe(17);

    // 2. Disabled IDB (fallback mode on open page): limit change saved to LS (23) wins on mutual coverage.
    capturedBlob = undefined;
    anchorClick.mockClear();
    const spy = failReads(KEY_REVIEW_SESSION, 1);
    await loadSession();
    spy.mockRestore();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(false);

    const fallbackLimits = {
      ...DEFAULT_LIMITS,
      name: { ...DEFAULT_LIMITS.name, maxNewPerDay: 23 },
    };
    await saveSession({
      cards: [makeReviewedCard(1, 3, "2026-05-10")],
      limits: fallbackLimits,
    });

    const disabledRes = await exportProgress();
    expect(disabledRes).toEqual({ ok: true });
    const disabledParsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(disabledParsed.cards[0].state.reps).toBe(3);
    expect(disabledParsed.limits.name.maxNewPerDay).toBe(23);
  });

  it("downloads nothing when IndexedDB holds a corrupt unparseable record", async () => {
    const db = await openAppDb();
    await db.put(STORE_KV, "{not-json", KEY_REVIEW_SESSION);

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(anchorClick).not.toHaveBeenCalled();
  });

  it("downloads nothing when IndexedDB holds a present non-string object record and localStorage is absent", async () => {
    const db = await openAppDb();
    await db.put(
      STORE_KV,
      { cards: [makeReviewedCard(1, 3)], limits: DEFAULT_LIMITS },
      KEY_REVIEW_SESSION,
    );

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(capturedBlob).toBeUndefined();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);
  });

  it.each([
    ["null", null],
    ["number", 42],
    ["undefined", undefined],
  ])("downloads nothing when IndexedDB holds a present %s record and localStorage is absent", async (_label, corruptValue) => {
    const db = await openAppDb();
    await db.put(STORE_KV, corruptValue, KEY_REVIEW_SESSION);

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(capturedBlob).toBeUndefined();
  });

  it("downloads nothing when IndexedDB cannot be opened on a browser that supports IndexedDB", async () => {
    await saveSession({
      cards: [makeReviewedCard(1, 3)],
      limits: DEFAULT_LIMITS,
    });
    await __resetForTests();

    vi.spyOn(globalThis.indexedDB, "open").mockImplementation(() => {
      throw new DOMException("blocked", "InvalidStateError");
    });

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(anchorClick).not.toHaveBeenCalled();
  });

  it("preserves IDB availability and subsequent save routing when two async VersionError open rejections occur (#2474)", async () => {
    // Pre-create the database at version 3 (> DB_VERSION=2) so fake-indexeddb
    // asynchronously rejects both openDB(DB_NAME, 2) attempts with VersionError.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("poke-memory", 3);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_KV)) {
          req.result.createObjectStore(STORE_KV);
        }
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    await __resetForTests();
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(anchorClick).not.toHaveBeenCalled();
    expect(capturedBlob).toBeUndefined();
    // Crucial: async open rejections during export MUST NOT flip IDB off!
    expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(true);

    // Once the conflicting v3 DB is gone, subsequent saveSession MUST still
    // route to IndexedDB rather than falling back to localStorage.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase("poke-memory");
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });

    const saveRes = await saveSession({
      cards: [makeReviewedCard(25, 4)],
      limits: DEFAULT_LIMITS,
    });
    expect(saveRes).toEqual({ ok: true });
    expect(lsStore.get(KEY_REVIEW_SESSION)).toBeUndefined();

    const db = await openAppDb();
    const rawInIdb = await db.get(STORE_KV, KEY_REVIEW_SESSION);
    expect(typeof rawInIdb).toBe("string");
    expect(JSON.parse(rawInIdb as string).cards[0].id).toBe(25);
  });

  it("exports from localStorage on a browser without IndexedDB", async () => {
    const lsSession = { cards: [makeReviewedCard(7, 4)], limits: DEFAULT_LIMITS };
    lsStore.set(KEY_REVIEW_SESSION, JSON.stringify(lsSession));
    vi.stubGlobal("indexedDB", undefined);

    const result = await exportProgress();
    expect(result).toEqual({ ok: true });
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0].id).toBe(7);
  });

  it("downloads nothing when IDB is empty and localStorage.getItem throws", async () => {
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: () => {
          throw new DOMException("SecurityError");
        },
        setItem: () => {},
        removeItem: () => {},
      },
      dispatchEvent: () => true,
    });

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(anchorClick).not.toHaveBeenCalled();
  });

  it("downloads nothing when IDB is empty and localStorage holds corrupt JSON", async () => {
    lsStore.set(KEY_REVIEW_SESSION, "not-valid-json");

    const result = await exportProgress();
    expect(result).toEqual({ ok: false, reason: "read-failed" });
    expect(anchorClick).not.toHaveBeenCalled();
  });

  it("exports a pre-migration localStorage session when IDB has no record", async () => {
    const lsSession = { cards: [makeReviewedCard(25, 6)], limits: DEFAULT_LIMITS };
    lsStore.set(KEY_REVIEW_SESSION, JSON.stringify(lsSession));

    const result = await exportProgress();
    expect(result).toEqual({ ok: true });
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0].id).toBe(25);
  });

  it("exports an empty backup cleanly on a genuinely fresh device with no stored session", async () => {
    const result = await exportProgress();
    expect(result).toEqual({ ok: true });
    expect(anchorClick).toHaveBeenCalledOnce();
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(isBackupFile(parsed)).toBe(true);
    expect(parsed.cards).toEqual([]);
  });

  it("readSessionForExport returns null session on SSR when window is undefined", async () => {
    vi.stubGlobal("window", undefined);
    await expect(readSessionForExport()).resolves.toEqual({ ok: true, session: null });
  });
});

// ---------------------------------------------------------------------------
// Deterministic seeded property / invariant tests for resolveSessionForExport
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function reviewedMap(session: SavedSession | null): Map<number, { reps: number; lapses: number; lastReview: string }> {
  const map = new Map<number, { reps: number; lapses: number; lastReview: string }>();
  if (!session) return map;
  for (const card of session.cards) {
    const { firstSeen, lastReview, reps, lapses } = card.state;
    if (firstSeen === null && lastReview === null && reps === 0 && lapses === 0) continue;
    map.set(card.id, { reps, lapses, lastReview: lastReview ?? "" });
  }
  return map;
}

function oracleCovers(a: SavedSession | null, b: SavedSession | null): boolean {
  const ma = reviewedMap(a);
  for (const [id, sb] of reviewedMap(b)) {
    const sa = ma.get(id);
    if (!sa) return false;
    if (sa.reps < sb.reps || sa.lapses < sb.lapses || sa.lastReview < sb.lastReview) return false;
  }
  return true;
}

describe("resolveSessionForExport - deterministic seeded invariants (400 seeds)", () => {
  const DATES = ["2026-05-08", "2026-05-09", "2026-05-10", "2026-05-11"] as const;

  function randomSession(rng: () => number): SavedSession {
    const count = Math.floor(rng() * 5); // 0..4 cards
    const cards: NameReviewCard[] = [];
    for (let i = 1; i <= count; i++) {
      const reviewed = rng() < 0.65;
      const reps = reviewed ? 1 + Math.floor(rng() * 6) : 0;
      const lapses = reviewed ? Math.floor(rng() * 3) : 0;
      const date = DATES[Math.floor(rng() * DATES.length)];
      cards.push(makeReviewedCard(i, reps, reviewed ? date : null, lapses));
    }
    const maxNewPerDay = 5 + Math.floor(rng() * 25);
    return {
      cards,
      limits: {
        ...DEFAULT_LIMITS,
        name: { ...DEFAULT_LIMITS.name, maxNewPerDay },
      },
    };
  }

  it("matches the independent oracle and never silently drops reviewed cards or authoritative limits across 400 seeds", () => {
    const SEEDS = 400;
    let okCount = 0;
    let failCount = 0;
    let mutualEnabledCount = 0;
    let mutualDisabledCount = 0;

    for (let seed = 1; seed <= SEEDS; seed++) {
      const rng = mulberry32(seed * 7919);

      const idbMode = Math.floor(rng() * 6); // 0=ok(null), 1=ok(valid), 2=ok(corrupt json), 3=failed, 4=unavailable, 5=corrupt non-string
      const hasIndexedDB = rng() < 0.7;
      const idbWasAvailable = rng() < 0.5;
      const lsMode = Math.floor(rng() * 4); // 0=null, 1=valid, 2=corrupt, 3=throws

      const idbSession = idbMode === 1 ? randomSession(rng) : null;
      const idb: ExportSessionReadInput["idb"] =
        idbMode === 0
          ? { status: "ok", value: null }
          : idbMode === 1
            ? { status: "ok", value: JSON.stringify(idbSession) }
            : idbMode === 2
              ? { status: "ok", value: "{corrupt" }
              : idbMode === 3
                ? { status: "failed" }
                : idbMode === 4
                  ? { status: "unavailable" }
                  : { status: "corrupt" };

      const lsSession =
        lsMode === 1
          ? idbSession !== null && rng() < 0.4
            ? {
                cards: idbSession.cards,
                limits: {
                  ...DEFAULT_LIMITS,
                  name: { ...DEFAULT_LIMITS.name, maxNewPerDay: 5 + Math.floor(rng() * 25) },
                },
              }
            : randomSession(rng)
          : null;
      const ls: ExportSessionReadInput["ls"] =
        lsMode === 0
          ? { ok: true, raw: null }
          : lsMode === 1
            ? { ok: true, raw: JSON.stringify(lsSession) }
            : lsMode === 2
              ? { ok: true, raw: "{bad-ls" }
              : { ok: false };

      const result = resolveSessionForExport({ idb, hasIndexedDB, idbWasAvailable, ls });

      if (result.ok) {
        okCount++;
        // Invariant 1: never succeeds when IDB failed or unavailable on an IDB-capable browser.
        expect(idbMode).not.toBe(3);
        if (idbMode === 4) expect(hasIndexedDB).toBe(false);
        // Invariant 2: never succeeds when IDB holds corrupt JSON or a non-string record.
        expect(idbMode).not.toBe(2);
        expect(idbMode).not.toBe(5);
        // Invariant 3: never drops any reviewed card from IDB when IDB held a valid session.
        if (idbSession !== null) {
          expect(oracleCovers(result.session, idbSession)).toBe(true);
        }
        // Invariant 4: whenever LS is consulted (unavailable without IDB, or any
        // successful IDB read - whether IDB was enabled or previously disabled),
        // LS must not have failed/corrupted and no reviewed LS card may be dropped.
        const lsConsulted =
          (idbMode === 4 && !hasIndexedDB) ||
          idbMode === 0 ||
          idbMode === 1;
        if (lsConsulted) {
          expect(lsMode).toBeLessThan(2);
          if (lsSession !== null) {
            expect(oracleCovers(result.session, lsSession)).toBe(true);
          }
        }
        // Invariant 5: when both stores hold valid sessions, mutual card coverage
        // preserves the active store's authoritative limits (IDB when enabled,
        // localStorage when IDB was disabled on the page).
        if (idbSession !== null && lsSession !== null) {
          const idbCoversLs = oracleCovers(idbSession, lsSession);
          const lsCoversIdb = oracleCovers(lsSession, idbSession);
          if (idbCoversLs && lsCoversIdb) {
            if (idbWasAvailable) {
              mutualEnabledCount++;
              expect(result.session!.limits).toEqual(idbSession.limits);
            } else {
              mutualDisabledCount++;
              expect(result.session!.limits).toEqual(lsSession.limits);
            }
          } else if (idbCoversLs) {
            expect(result.session!.limits).toEqual(idbSession.limits);
          } else {
            expect(result.session!.limits).toEqual(lsSession.limits);
          }
        }
      } else {
        failCount++;
        // Invariant 6: failure reason must match the exact oracle cause.
        if (idbMode === 3) {
          expect(result.reason).toBe("idb-failed");
        } else if (idbMode === 5) {
          expect(result.reason).toBe("corrupt");
        } else if (idbMode === 4 && hasIndexedDB) {
          expect(result.reason).toBe("idb-unavailable");
        } else if (idbMode === 2) {
          expect(result.reason).toBe("corrupt");
        } else if (lsMode === 3) {
          expect(result.reason).toBe("ls-failed");
        } else if (lsMode === 2) {
          expect(result.reason).toBe("corrupt");
        } else {
          expect(result.reason).toBe("diverged");
          expect(oracleCovers(lsSession, idbSession)).toBe(false);
          expect(oracleCovers(idbSession, lsSession)).toBe(false);
        }
      }
    }

    // Ensure success, failure, and mutual-coverage regions were thoroughly exercised.
    expect(okCount).toBeGreaterThan(50);
    expect(failCount).toBeGreaterThan(50);
    expect(mutualEnabledCount).toBeGreaterThan(0);
    expect(mutualDisabledCount).toBeGreaterThan(0);
  });
});
