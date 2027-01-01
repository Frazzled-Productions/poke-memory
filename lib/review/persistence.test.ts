import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadSession, saveSession, mergeSessionAtomic, type SavedSession } from "./persistence";
import { setPageOwner } from "@/lib/sync/deviceOwner";
import { __resetForTests } from "@/lib/idb/db";
import * as idbModule from "@/lib/idb/db";
import type { ReverseReviewCard, NameReviewCard, ReverseEvolutionReviewCard, DailyLimits } from "./session";
import { DEFAULT_LIMITS } from "./session";
import { initialReviewState } from "@/lib/srs/scheduler";
import { REVERSE_ID_OFFSET, REVERSE_EDGE_ID_BASE } from "@/lib/pokemon/seed";

// fake-indexeddb/auto is installed by vitest.setup.node.ts and polyfills
// globalThis.indexedDB. Reset the database between test suites to avoid
// state leaking across tests.

const NOW = new Date("2026-05-11T12:00:00Z");

const defaultLimits: DailyLimits = DEFAULT_LIMITS;

function makeNameCard(): NameReviewCard {
  return {
    id: 1,
    speciesId: 1,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: "Bulbasaur",
    cardType: "name",
    subjectKey: "1",
    name: "bulbasaur",
    spriteUrl: "https://example.com/1.png",
    types: ["grass"],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "A strange seed was planted on its back at birth.",
    flavorTexts: ["A strange seed.", "It bears the seed."],
    evolutionChain: [
      { speciesId: 1, name: "bulbasaur", evolvesFromId: null },
      { speciesId: 2, name: "ivysaur", evolvesFromId: 1 },
    ],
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
    state: initialReviewState(NOW),
  };
}

function makeReverseCard(): ReverseReviewCard {
  return {
    id: REVERSE_ID_OFFSET + 1,
    speciesId: 1,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: "Bulbasaur",
    pokemonId: 1,
    cardType: "reverse",
    subjectKey: "1",
    name: "bulbasaur",
    spriteUrl: "https://example.com/1.png",
    types: ["grass"],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "A strange seed was planted on its back at birth.",
    flavorTexts: ["A strange seed.", "It bears the seed."],
    evolutionChain: [
      { speciesId: 1, name: "bulbasaur", evolvesFromId: null },
      { speciesId: 2, name: "ivysaur", evolvesFromId: 1 },
    ],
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
    state: initialReviewState(NOW),
  };
}

function makeReverseEvolutionCard(): ReverseEvolutionReviewCard {
  // Mirrors the shape produced by buildSession for reverse-evolution cards:
  // spread of EvolutionCard (preEvo*/postEvo* fields, triggerPhrase) + the
  // reverse-edge id, subjectKey, and state. NO `name`/`spriteUrl` - those
  // live on `preEvoName`/`postEvoName` etc. Regression test for the
  // persistence validator falling through to the non-evolution branch and
  // wiping every saved session that contained a rev-evo card (#343 follow-up).
  return {
    cardType: "reverse-evolution",
    id: REVERSE_EDGE_ID_BASE + 1,
    preEvoId: 1,
    preEvoName: "bulbasaur",
    preEvoSpriteUrl: "https://example.com/1.png",
    postEvoId: 2,
    postEvoName: "ivysaur",
    postEvoSpriteUrl: "https://example.com/2.png",
    triggerPhrase: "at level 16",
    subjectKey: "1>>>2",
    state: initialReviewState(NOW),
  } as ReverseEvolutionReviewCard;
}

// Reset the IDB database between tests to avoid state leaking.
async function resetIdb() {
  // Close the open DB connection first so deleteDatabase doesn't get blocked.
  await __resetForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase("poke-memory");
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve(); // treat blocked as done
  });
}

describe("saveSession / loadSession (IDB-backed)", () => {
  beforeEach(async () => {
    await resetIdb();
    // Stub window for node env (fake-indexeddb doesn't attach window).
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null;
      storageArea: unknown;
      newValue: string | null;
      constructor(type: string, init: { key?: string | null; storageArea?: unknown; newValue?: string | null } = {}) {
        super(type);
        this.key = init.key ?? null;
        this.storageArea = init.storageArea ?? null;
        this.newValue = init.newValue ?? null;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns null when no session stored", async () => {
    const result = await loadSession();
    expect(result).toBeNull();
  });

  it("returns { ok: true } on successful save", async () => {
    const result = await saveSession({ cards: [makeReverseCard()], limits: defaultLimits });
    expect(result.ok).toBe(true);
  });

  it("round-trips a session through IDB", async () => {
    const card = makeReverseCard();
    await saveSession({ cards: [card], limits: defaultLimits });

    const loaded = await loadSession();
    expect(loaded).not.toBeNull();
    expect(loaded!.cards).toHaveLength(1);
    expect(loaded!.cards[0].cardType).toBe("reverse");
    expect(loaded!.cards[0].state.dueDate).toBe(card.state.dueDate);
  });

  it("strips flavorTexts and evolutionChain from reverse cards before writing", async () => {
    const card = makeReverseCard();
    await saveSession({ cards: [card], limits: defaultLimits });

    const loaded = await loadSession();
    expect(loaded).not.toBeNull();
    // flavorTexts / evolutionChain are stripped by serializeCard
    const storedCard = loaded!.cards[0] as Record<string, unknown>;
    expect(storedCard.flavorTexts).toBeUndefined();
    expect(storedCard.evolutionChain).toBeUndefined();
    expect(storedCard.name).toBe("bulbasaur");
  });

  it("strips flavorTexts and evolutionChain from name cards before writing", async () => {
    const card = makeNameCard();
    await saveSession({ cards: [card], limits: defaultLimits });

    const loaded = await loadSession();
    expect(loaded).not.toBeNull();
    const storedCard = loaded!.cards[0] as Record<string, unknown>;
    expect(storedCard.flavorTexts).toBeUndefined();
    expect(storedCard.evolutionChain).toBeUndefined();
    expect(storedCard.name).toBe("bulbasaur");
  });

  it("preserves flavorText (singular) on name cards", async () => {
    const card = makeNameCard();
    await saveSession({ cards: [card], limits: defaultLimits });

    const loaded = await loadSession();
    expect(loaded).not.toBeNull();
    const storedCard = loaded!.cards[0] as Record<string, unknown>;
    expect(storedCard.flavorText).toBe("A strange seed was planted on its back at birth.");
  });

  // Regression: rev-evo cards (introduced in #343) inherit the EvolutionCard
  // shape - no top-level `name`/`spriteUrl`. The validator used to fall
  // through to the "non-evolution" branch and reject them, so parseSession
  // returned null for any session that included one and every reload silently
  // wiped the user's progress to a fresh-seed state. Force-pull-from-cloud
  // didn't "fix" it because the next reload re-parsed the freshly-written IDB
  // and threw it out again.
  it("round-trips a reverse-evolution card through IDB", async () => {
    const card = makeReverseEvolutionCard();
    await saveSession({ cards: [card], limits: defaultLimits });

    const loaded = await loadSession();
    expect(loaded).not.toBeNull();
    expect(loaded!.cards).toHaveLength(1);
    expect(loaded!.cards[0].cardType).toBe("reverse-evolution");
    expect(loaded!.cards[0].id).toBe(card.id);
  });

  it("keeps the session valid when a name card and a rev-evo card are saved together", async () => {
    await saveSession({
      cards: [makeNameCard(), makeReverseEvolutionCard()],
      limits: defaultLimits,
    });

    const loaded = await loadSession();
    expect(loaded).not.toBeNull();
    expect(loaded!.cards).toHaveLength(2);
    expect(loaded!.cards.map((c) => c.cardType).sort()).toEqual([
      "name",
      "reverse-evolution",
    ]);
  });

  it("falls back to localStorage when idbSet silently fails (isIdbAvailable returns false post-write)", async () => {
    const lsData: Record<string, string> = {};
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: () => null,
        setItem: (k: string, v: string) => { lsData[k] = v; },
        removeItem: () => {},
      },
      dispatchEvent: () => true,
    });

    // Simulate idbSet silently failing: isIdbAvailable returns true on the
    // pre-write guard (so we enter the IDB path) but false after the write
    // (as if idbSet caught an internal error and flipped the flag).
    vi.spyOn(idbModule, "isIdbAvailable")
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);

    const result = await saveSession({ cards: [makeReverseCard()], limits: defaultLimits });

    expect(result.ok).toBe(true);
    expect(lsData["poke-memory:review-session:v1"]).toBeDefined();
  });
});

// ─── New IDB-path tests (closes #1015) ────────────────────────────────────────
//
// The three scenarios below were not covered by the existing suite:
//   A) loadSession when isIdbAvailable() is already false on entry - must
//      skip IDB entirely and delegate straight to loadSessionLS.
//   B) loadSession when idbGet itself throws - the catch branch on line 326 in
//      persistence.ts must fall back to loadSessionLS rather than propagating.
//   C) loadSession when IDB has no entry for the key - must fall back to
//      loadSessionLS as a last resort (covers the localStorage-to-IDB migration
//      window documented in the inline comment).
//   D) saveSession when idbSet swallows an internal error (real idb-layer
//      failure, not just a mocked isIdbAvailable result) - the post-write
//      availability check must detect the flip and write to localStorage instead.
//
// Tests A–C use vi.spyOn on the already-imported idbModule bindings.
// Test D uses vi.resetModules() + vi.doMock('idb', …) + dynamic imports so the
// real idbSet / saveSession run against a module whose underlying idb.put always
// rejects - matching the pattern used in lib/idb/db.test.ts error-flip tests.

describe("loadSession - IDB unavailable on entry (isIdbAvailable returns false)", () => {
  // Minimal localStorage stub with a valid saved session.
  const validSessionJson = JSON.stringify({
    cards: [],
    limits: DEFAULT_LIMITS,
  });

  beforeEach(async () => {
    await resetIdb();
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: (_k: string) => validSessionJson,
        setItem: () => {},
        removeItem: () => {},
      },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("delegates to loadSessionLS without touching IDB when isIdbAvailable returns false", async () => {
    // Force isIdbAvailable to report false on the entry guard inside loadSession.
    vi.spyOn(idbModule, "isIdbAvailable").mockReturnValue(false);
    // idbGet must not be called - spy to detect any accidental call.
    const idbGetSpy = vi.spyOn(idbModule, "idbGet");

    const result = await loadSession();

    // localStorage had a valid (empty-cards) session - loadSessionLS should
    // have returned it.
    expect(result).not.toBeNull();
    expect(result!.cards).toHaveLength(0);
    // idbGet must never have been called.
    expect(idbGetSpy).not.toHaveBeenCalled();
  });

  it("returns null when isIdbAvailable is false and localStorage is also empty", async () => {
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    vi.spyOn(idbModule, "isIdbAvailable").mockReturnValue(false);

    const result = await loadSession();
    expect(result).toBeNull();
  });
});

describe("loadSession - IDB read throws, falls back to localStorage", () => {
  const validSessionJson = JSON.stringify({
    cards: [],
    limits: DEFAULT_LIMITS,
  });

  beforeEach(async () => {
    await resetIdb();
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: (_k: string) => validSessionJson,
        setItem: () => {},
        removeItem: () => {},
      },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("falls back to localStorage when idbGet throws", async () => {
    // idbGet is available (isIdbAvailable returns true) but the read itself
    // throws - persistence.ts's catch block on line ~326 must rescue this and
    // delegate to loadSessionLS.
    vi.spyOn(idbModule, "idbGet").mockRejectedValue(new DOMException("UnknownError"));

    const result = await loadSession();

    // The catch branch should have called loadSessionLS which reads from the
    // localStorage stub above (validSessionJson has an empty cards array).
    expect(result).not.toBeNull();
    expect(result!.cards).toHaveLength(0);
  });

  it("returns null when idbGet throws and localStorage is also empty", async () => {
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    vi.spyOn(idbModule, "idbGet").mockRejectedValue(new DOMException("UnknownError"));

    const result = await loadSession();
    expect(result).toBeNull();
  });
});

describe("loadSession - IDB returns null, falls back to localStorage", () => {
  // Covers the window between migrateFromLocalStorage running and a fresh
  // install: IDB has no entry for the key, so loadSession checks localStorage
  // as a last resort (the comment at line ~321 in persistence.ts explains this).
  beforeEach(async () => {
    await resetIdb();
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reads from localStorage when IDB has no entry for the session key", async () => {
    const card = makeNameCard();
    const lsJson = JSON.stringify({ cards: [{ ...card, flavorTexts: undefined, evolutionChain: undefined }], limits: DEFAULT_LIMITS });

    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: (k: string) => (k === "poke-memory:review-session:v1" ? lsJson : null),
        setItem: () => {},
        removeItem: () => {},
      },
      dispatchEvent: () => true,
    });

    // idbGet will return null for a key not in IDB (IDB is empty after resetIdb).
    const result = await loadSession();

    expect(result).not.toBeNull();
    expect(result!.cards).toHaveLength(1);
    expect(result!.cards[0].cardType).toBe("name");
  });

  it("returns null when both IDB and localStorage have no session", async () => {
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });

    // IDB is empty, localStorage returns null - loadSession must return null.
    const result = await loadSession();
    expect(result).toBeNull();
  });
});

describe("saveSession - real idbSet failure swallowed, localStorage fallback triggered", () => {
  // Uses vi.resetModules() + vi.doMock('idb', …) so both the db.ts module
  // (which holds the idbAvailable flag) and persistence.ts run against a
  // mocked idb whose db.put always rejects. This exercises the full path:
  //   idbSet called → db.put throws → idbSet catches, flips idbAvailable →
  //   saveSession checks isIdbAvailable post-write, finds false →
  //   falls back to saveSessionLS.
  //
  // This is a white-box integration test within the lib layer; it does NOT
  // mock isIdbAvailable itself.

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
    // Mock the idb module so db.put always rejects, simulating a quota or
    // corruption error that idbSet will catch and swallow.
    vi.doMock("idb", () => ({
      openDB: vi.fn().mockResolvedValue({
        objectStoreNames: { contains: () => true },
        get: vi.fn().mockResolvedValue(undefined),
        put: vi.fn().mockRejectedValue(new DOMException("QuotaExceededError")),
        delete: vi.fn().mockResolvedValue(undefined),
        close: vi.fn(),
      }),
    }));
  });

  afterEach(async () => {
    vi.doUnmock("idb");
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("writes to localStorage when idbSet swallows a real put-rejection", async () => {
    const lsData: Record<string, string> = {};
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: () => null,
        setItem: (k: string, v: string) => { lsData[k] = v; },
        removeItem: () => {},
      },
      dispatchEvent: () => true,
    });

    // Dynamic imports pick up the vi.doMock above.
    const { saveSession: save } = await import("./persistence");

    const result = await save({ cards: [makeReverseCard()], limits: DEFAULT_LIMITS });

    // idbSet swallowed the error and flipped idbAvailable - saveSession must
    // have fallen back to saveSessionLS, written to localStorage, and returned
    // { ok: true }.
    expect(result.ok).toBe(true);
    expect(lsData["poke-memory:review-session:v1"]).toBeDefined();
  });

  it("returns { ok: true } when the localStorage fallback write succeeds after idbSet failure", async () => {
    const { saveSession: save } = await import("./persistence");
    const result = await save({ cards: [], limits: DEFAULT_LIMITS });
    expect(result.ok).toBe(true);
  });
});

describe("saveSession (synthetic StorageEvent dispatch)", () => {
  beforeEach(async () => {
    await resetIdb();
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null;
      storageArea: unknown;
      newValue: string | null;
      constructor(type: string, init: { key?: string | null; storageArea?: unknown; newValue?: string | null } = {}) {
        super(type);
        this.key = init.key ?? null;
        this.storageArea = init.storageArea ?? null;
        this.newValue = init.newValue ?? null;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("dispatches a same-tab StorageEvent for the session key on a successful write", async () => {
    const dispatched: Event[] = [];
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: (e: Event) => { dispatched.push(e); return true; },
    });

    const result = await saveSession({ cards: [makeReverseCard()], limits: defaultLimits });

    expect(result.ok).toBe(true);
    // saveSession dispatches two events: a synthetic StorageEvent (to wake
    // same-tab useLocalStorageKey subscribers) and a CustomEvent for the
    // SESSION_CHANGED_EVENT channel (to wake BottomTabBar on WebKit).
    expect(dispatched).toHaveLength(2);
    expect((dispatched[0] as unknown as { key: string }).key).toBe(
      "poke-memory:review-session:v1",
    );
    expect(dispatched[1].type).toBe("poke-memory:session-changed");
  });
});

describe("mergeSessionAtomic (#2481)", () => {
  beforeEach(async () => {
    await resetIdb();
    const store = new Map<string, string>();
    const ls = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    };
    vi.stubGlobal("localStorage", ls);
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: ls,
      dispatchEvent: () => true,
    });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
    setPageOwner(null);
  });

  afterEach(() => {
    setPageOwner(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("serialises a concurrent saveSession and mergeSessionAtomic on the same tick without losing the grade", async () => {
    const base = makeNameCard();
    await saveSession({ cards: [base], limits: defaultLimits });

    const graded = {
      ...base,
      state: { ...base.state, reps: 3, lastReview: "2026-12-25", firstSeen: "2026-12-01" },
    };

    // Launch saveSession(graded) and mergeSessionAtomic concurrently on the same tick.
    const [saveRes, mergeRes] = await Promise.all([
      saveSession({ cards: [graded], limits: defaultLimits }),
      mergeSessionAtomic((current) => {
        // Must observe the freshly saved graded card (reps: 3), not stale reps: 0.
        expect(current?.cards[0].state.reps).toBe(3);
        return {
          cards: current!.cards,
          limits: current!.limits,
        };
      }),
    ]);

    expect(saveRes).toEqual({ ok: true });
    expect(mergeRes.ok).toBe(true);
    const final = await loadSession();
    expect(final?.cards[0].state.reps).toBe(3);
  });

  it("refuses with unseen when IDB was disabled and holds reviewed cards missing from localStorage", async () => {
    const reviewed = {
      ...makeNameCard(),
      state: { ...makeNameCard().state, reps: 4, firstSeen: "2026-05-01", lastReview: "2026-05-10" },
    };
    await saveSession({ cards: [reviewed], limits: defaultLimits });
    idbModule.idbTurnOff("poke-memory:review-session:v1");

    const mergeFn = vi.fn((s) => s ?? { cards: [], limits: defaultLimits });
    const result = await mergeSessionAtomic(mergeFn);

    expect(result).toEqual({ ok: false, reason: "unseen" });
    expect(mergeFn).not.toHaveBeenCalled();
  });

  it("merges against localStorage without touching IDB when IDB is disabled and unreadable", async () => {
    const card = makeNameCard();
    const lsJson = JSON.stringify({
      cards: [{ ...card, flavorTexts: undefined, evolutionChain: undefined }],
      limits: defaultLimits,
    });
    const lsMap = new Map<string, string>([["poke-memory:review-session:v1", lsJson]]);
    const ls = {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => { lsMap.set(k, v); },
      removeItem: (k: string) => { lsMap.delete(k); },
    };
    vi.stubGlobal("localStorage", ls);
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: ls,
      dispatchEvent: () => true,
    });

    idbModule.idbTurnOff("poke-memory:review-session:v1");
    vi.spyOn(idbModule, "idbTryGet").mockResolvedValue({ status: "failed" });
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put");

    const result = await mergeSessionAtomic((current) => ({
      cards: (current?.cards ?? []).map((c) => ({
        ...c,
        state: { ...c.state, reps: 2 },
      })),
      limits: current?.limits ?? defaultLimits,
    }));

    expect(result.ok).toBe(true);
    expect(putSpy).not.toHaveBeenCalled();
    expect(lsMap.get("poke-memory:review-session:v1")).toContain('"reps":2');
  });

  async function saveGradedIdbOnlySession(reps = 4) {
    const base = makeNameCard();
    const graded = {
      ...base,
      state: { ...base.state, reps, firstSeen: "2026-12-01", lastReview: "2026-12-25" },
    };
    await saveSession({ cards: [graded], limits: defaultLimits });
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
  }

  it("aborts without writing stale localStorage or disabling IDB when transactional IDB read fails after an IDB-only grade", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await saveGradedIdbOnlySession(4);

    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(() => {
      throw new DOMException("transient read abort", "AbortError");
    });

    const mergeFn = vi.fn((current: SavedSession | null) => current ?? { cards: [], limits: defaultLimits });
    const result = await mergeSessionAtomic(mergeFn);

    expect(result).toEqual({ ok: false, reason: "unknown" });
    expect(mergeFn).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    expect(idbModule.isIdbAvailable("poke-memory:review-session:v1")).toBe(true);
    expect(warn).toHaveBeenCalled();

    const intact = await loadSession();
    expect(intact?.cards[0].state.reps).toBe(4);
    warn.mockRestore();
  });

  it("propagates a throwing merge callback without retrying on different data, disabling IDB, or writing localStorage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await saveGradedIdbOnlySession(4);

    const boom = new Error("merge callback boom");
    const mergeFn = vi.fn<(current: SavedSession | null) => SavedSession>(() => {
      throw boom;
    });

    await expect(mergeSessionAtomic(mergeFn)).rejects.toThrow("merge callback boom");

    expect(mergeFn).toHaveBeenCalledTimes(1);
    expect(mergeFn.mock.calls[0][0]?.cards[0].state.reps).toBe(4);
    expect(idbModule.isIdbAvailable("poke-memory:review-session:v1")).toBe(true);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    expect(warn).not.toHaveBeenCalled();

    // Queue must not be wedged after a throwing callback, and original IDB data stays intact.
    const next = await mergeSessionAtomic((current) => {
      expect(current?.cards[0].state.reps).toBe(4);
      return current!;
    });
    expect(next.ok).toBe(true);
    warn.mockRestore();
  });

  it("aborts without disabling IDB, writing localStorage, or hiding progress on an actual indexedDB.open rejection", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await saveGradedIdbOnlySession(4);
    // Close the cached DB connection without wiping IDB data so the next
    // mergeSessionAtomic executes a real indexedDB.open() call (hitting db.ts:77).
    await __resetForTests();

    const origOpen = indexedDB.open.bind(indexedDB);
    // Asking fake-indexeddb to open the existing v2 database at v1 triggers a
    // genuine asynchronous IDBOpenDBRequest VersionError rejection through
    // idb's openDB() and lib/idb/db.ts:77.
    vi.spyOn(indexedDB, "open").mockImplementationOnce((name) => origOpen(name, 1));

    const mergeFn = vi.fn(() => ({
      cards: [makeNameCard()],
      limits: defaultLimits,
    }));
    const result = await mergeSessionAtomic(mergeFn);

    expect(result).toEqual({ ok: false, reason: "unknown" });
    expect(mergeFn).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
    // Crucial: lib/idb/db.ts:77 must NOT leave IDB disabled for the open page.
    expect(idbModule.isIdbAvailable("poke-memory:review-session:v1")).toBe(true);
    expect(warn).toHaveBeenCalled();

    // Existing IDB progress must remain readable and the next atomic merge must succeed.
    const intact = await loadSession();
    expect(intact?.cards[0].state.reps).toBe(4);
    const recovered = await mergeSessionAtomic((current) => {
      expect(current?.cards[0].state.reps).toBe(4);
      return current!;
    });
    expect(recovered.ok).toBe(true);
    warn.mockRestore();
  });

  it.each([
    ["with IDB enabled", false],
    ["after idbTurnOff", true],
  ] as const)(
    "fails closed %s without invoking merge or overwriting storage when IDB holds malformed JSON, non-string data, or stored undefined",
    async (_label, disableSessionKey) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const db = await idbModule.openAppDb();
      const setItemSpy = vi.spyOn(window.localStorage, "setItem");
      if (disableSessionKey) {
        idbModule.idbTurnOff("poke-memory:review-session:v1");
      }

      for (const corruptValue of ["{not-valid-json", '{"cards":"bad"}', { corrupt: true }, undefined]) {
        await db.put(idbModule.STORE_KV, corruptValue, "poke-memory:review-session:v1");
        const mergeFn = vi.fn(() => ({ cards: [makeNameCard()], limits: defaultLimits }));

        const result = await mergeSessionAtomic(mergeFn);

        expect(result).toEqual({ ok: false, reason: "unknown" });
        expect(mergeFn).not.toHaveBeenCalled();
        expect(setItemSpy).not.toHaveBeenCalled();
        expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBeNull();
        expect(await db.count(idbModule.STORE_KV, "poke-memory:review-session:v1")).toBe(1);
        expect(await db.get(idbModule.STORE_KV, "poke-memory:review-session:v1")).toEqual(corruptValue);
      }

      setItemSpy.mockRestore();
      warn.mockRestore();
    },
  );

  it("fails closed when localStorage.getItem throws on the IDB-absent or fallback path", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const origGetItem = window.localStorage.getItem.bind(window.localStorage);
    const setItemSpy = vi.spyOn(window.localStorage, "setItem");
    vi.spyOn(window.localStorage, "getItem").mockImplementation((key: string) => {
      if (key === "poke-memory:review-session:v1") {
        throw new DOMException("blocked", "SecurityError");
      }
      return origGetItem(key);
    });

    const mergeFn = vi.fn(() => ({ cards: [makeNameCard()], limits: defaultLimits }));
    const idbAbsentResult = await mergeSessionAtomic(mergeFn);

    expect(idbAbsentResult).toEqual({ ok: false, reason: "unknown" });
    expect(mergeFn).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    // Also fail closed on the no-IndexedDB fallback path.
    vi.stubGlobal("indexedDB", undefined);
    const fallbackResult = await mergeSessionAtomic(mergeFn);

    expect(fallbackResult).toEqual({ ok: false, reason: "unknown" });
    expect(mergeFn).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("fails closed when IDB is absent or unavailable and localStorage holds malformed JSON", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    window.localStorage.setItem("poke-memory:review-session:v1", "{truncated-ls");

    const mergeFn = vi.fn(() => ({ cards: [makeNameCard()], limits: defaultLimits }));
    const idbAbsentResult = await mergeSessionAtomic(mergeFn);

    expect(idbAbsentResult).toEqual({ ok: false, reason: "unknown" });
    expect(mergeFn).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBe("{truncated-ls");

    // Also fail closed on the no-IndexedDB fallback path.
    vi.stubGlobal("indexedDB", undefined);
    const fallbackResult = await mergeSessionAtomic(mergeFn);

    expect(fallbackResult).toEqual({ ok: false, reason: "unknown" });
    expect(mergeFn).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).toBe("{truncated-ls");
    warn.mockRestore();
  });

  it("falls back to localStorage on a browser without IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);

    const result = await mergeSessionAtomic(() => ({
      cards: [makeNameCard()],
      limits: defaultLimits,
    }));

    expect(result.ok).toBe(true);
    expect(window.localStorage.getItem("poke-memory:review-session:v1")).not.toBeNull();
  });

  it("returns unknown and writes nothing when pageIsStale becomes true before or during merge", async () => {
    const base = makeNameCard();
    await saveSession({ cards: [base], limits: defaultLimits });

    setPageOwner("ann");
    // Simulate another tab switching ownership to bob mid-merge.
    const result = await mergeSessionAtomic((current) => {
      window.localStorage.setItem("poke-memory:sync-status:v1", JSON.stringify({ ownerUserId: "bob" }));
      return {
        cards: (current?.cards ?? []).map((c) => ({ ...c, state: { ...c.state, reps: 9 } })),
        limits: current?.limits ?? defaultLimits,
      };
    });

    expect(result).toEqual({ ok: false, reason: "unknown" });
    // Stored session must remain at original reps: 0.
    const after = await loadSession();
    expect(after?.cards[0].state.reps).toBe(0);
  });

  it("returns ok with merged result when window is undefined (SSR)", async () => {
    vi.stubGlobal("window", undefined);
    const result = await mergeSessionAtomic(() => ({
      cards: [makeNameCard()],
      limits: defaultLimits,
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.before).toBeNull();
      expect(result.after.cards).toHaveLength(1);
    }
  });
});
