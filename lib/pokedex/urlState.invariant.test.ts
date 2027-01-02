/**
 * Deterministic seeded property and invariant tests for Pokédex URL state
 * synchronisation (`lib/pokedex/urlState.ts`, #2345).
 */
import { describe, it, expect } from "vitest";
import {
  buildPokedexUrl,
  createPokedexUrlState,
  getExternalHistoryRestoreSearch,
  reducePokedexUrlState,
  SEARCH_DEBOUNCE_MS,
  type PokedexUrlAction,
  type PokedexUrlState,
  type PokedexUrlTransition,
} from "./urlState";
import { parseFilters, type MasteryStatus, type PokedexFilters } from "@/lib/pokemon/filter";
import { parseSort, type PokedexSortOrder } from "./sort";

const EMPTY_FILTERS: PokedexFilters = {
  query: "",
  types: [],
  gen: null,
  hasAlternateForms: false,
  masteryStatus: "all",
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseUrlParts(url: string): { filters: PokedexFilters; sort: PokedexSortOrder } {
  const parsed = new URL(`https://example.test${url}`);
  return {
    filters: parseFilters(parsed.searchParams),
    sort: parseSort(parsed.searchParams.get("sort")),
  };
}

function assertUniquePendingUrls(state: PokedexUrlState): void {
  expect(new Set(state.pendingSelfUrls).size).toBe(state.pendingSelfUrls.length);
}

/**
 * Simulated Next.js App Router queue paired with `reducePokedexUrlState`.
 * Every non-null `navigateTo` (from user actions, debounce fires, or deferred
 * flushes inside `syncExternal`) is appended to `routerQueue`, and deliveries
 * can select any index in `routerQueue` independently of the tail URL.
 */
function createRouterHarness(
  initialFilters: PokedexFilters = EMPTY_FILTERS,
  initialSort: PokedexSortOrder = "national",
) {
  let state = createPokedexUrlState(initialFilters, initialSort);
  let routerQueue: string[] = [];
  let currentUrl = buildPokedexUrl(initialFilters, initialSort);

  const enqueueNav = (url: string | null) => {
    if (url === null) return;
    const tail = routerQueue.length > 0 ? routerQueue[routerQueue.length - 1] : currentUrl;
    if (url !== tail) routerQueue.push(url);
  };

  return {
    get state() {
      return state;
    },
    get routerQueue() {
      return routerQueue;
    },
    get currentUrl() {
      return currentUrl;
    },
    dispatch(action: PokedexUrlAction): PokedexUrlTransition {
      const t = reducePokedexUrlState(state, action);
      state = t.state;
      if (action.type === "unmount") {
        routerQueue = [];
      } else {
        enqueueNav(t.navigateTo);
      }
      assertUniquePendingUrls(state);
      return t;
    },
    deliverAt(index: number): PokedexUrlTransition {
      const url = routerQueue[index]!;
      routerQueue = routerQueue.slice(index + 1);
      currentUrl = url;
      const { filters, sort } = parseUrlParts(url);
      const t = reducePokedexUrlState(state, {
        type: "syncExternal",
        filters,
        sort,
        urlSort: sort,
      });
      state = t.state;
      enqueueNav(t.navigateTo);
      assertUniquePendingUrls(state);
      return t;
    },
    deliverExternal(
      filters: PokedexFilters,
      sort: PokedexSortOrder,
      options?: { isRestore?: boolean },
    ): PokedexUrlTransition {
      const url = buildPokedexUrl(filters, sort);
      routerQueue = [];
      currentUrl = url;
      const t = reducePokedexUrlState(state, {
        type: "syncExternal",
        filters,
        sort,
        urlSort: sort,
        ...(options?.isRestore ? { isRestore: true } : {}),
      });
      state = t.state;
      enqueueNav(t.navigateTo);
      assertUniquePendingUrls(state);
      return t;
    },
    drain(pickIndex: (len: number) => number = () => 0): number {
      let steps = 0;
      while (routerQueue.length > 0) {
        this.deliverAt(pickIndex(routerQueue.length));
        steps++;
        expect(steps).toBeLessThan(30);
      }
      return steps;
    },
  };
}

function applyExternalAndAssert(
  h: ReturnType<typeof createRouterHarness>,
  oracle: { filters: PokedexFilters; sort: PokedexSortOrder },
  extFilters: PokedexFilters,
  extSort: PokedexSortOrder,
  options?: { isRestore?: boolean },
): void {
  const t = h.deliverExternal(extFilters, extSort, options);
  expect(t.navigateTo).toBeNull();
  expect(t.timer).toBe("none");
  oracle.filters = { ...extFilters, query: oracle.filters.query };
  oracle.sort = extSort;
  expect(h.state.filters).toEqual(oracle.filters);
  expect(h.state.sort).toBe(oracle.sort);
  expect(h.state.pendingSelfUrls).toEqual([]);
  expect(h.state.deferredSelfUrl).toBeNull();
}

describe("buildPokedexUrl", () => {
  it("returns bare /pokedex for default filters and national sort", () => {
    expect(buildPokedexUrl(EMPTY_FILTERS, "national")).toBe("/pokedex");
  });

  it("serialises all active filter axes and non-default sort cleanly", () => {
    const url = buildPokedexUrl(
      {
        query: "bul",
        types: ["grass", "poison"],
        gen: 1,
        hasAlternateForms: true,
        masteryStatus: "mastered",
      },
      "alphabetical",
    );
    expect(url).toBe("/pokedex?q=bul&type=grass%2Cpoison&gen=1&forms=1&mastery=mastered&sort=alphabetical");
  });
});

describe("reducePokedexUrlState - edge cases", () => {
  it("ignores actions after unmount and cancels any pending timer", () => {
    let s = createPokedexUrlState(EMPTY_FILTERS, "national");
    const q = reducePokedexUrlState(s, { type: "query", query: "bul" });
    expect(q.timer).toBe("schedule");
    s = q.state;

    const u = reducePokedexUrlState(s, { type: "unmount" });
    expect(u.timer).toBe("cancel");
    expect(u.navigateTo).toBeNull();
    s = u.state;

    // Even if a stray debounceFire or user action arrives after unmount, nothing navigates.
    for (const action of [
      { type: "debounceFire" },
      { type: "query", query: "char" },
      { type: "toggleType", pokemonType: "fire" },
    ] as PokedexUrlAction[]) {
      const res = reducePokedexUrlState(s, action);
      expect(res.navigateTo).toBeNull();
      expect(res.timer).toBe("none");
    }

    // StrictMode remount restores mounted flag cleanly.
    const remount = reducePokedexUrlState(s, { type: "mount" });
    expect(remount.state.mounted).toBe(true);
    expect(remount.navigateTo).toBeNull();
  });

  it("is a no-op when debounceFire arrives with no pending query", () => {
    const s = createPokedexUrlState(EMPTY_FILTERS, "national");
    const res = reducePokedexUrlState(s, { type: "debounceFire" });
    expect(res.navigateTo).toBeNull();
    expect(res.timer).toBe("none");
  });

  it("keeps latest external filter updates when a pending search debounce fires", () => {
    let s = createPokedexUrlState(EMPTY_FILTERS, "national");
    s = reducePokedexUrlState(s, { type: "query", query: "pik" }).state;
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, types: ["electric"], gen: 1 },
      sort: "alphabetical",
    }).state;

    const fired = reducePokedexUrlState(s, { type: "debounceFire" });
    expect(fired.navigateTo).toBe("/pokedex?q=pik&type=electric&gen=1&sort=alphabetical");
  });

  it("ignores a stale self-navigation echo (q=b) after newer filter+query changes and preserves type=fire", () => {
    let s = createPokedexUrlState(EMPTY_FILTERS, "national");

    // 1. Type "b" and let debounce fire -> emits /pokedex?q=b (still in flight).
    s = reducePokedexUrlState(s, { type: "query", query: "b" }).state;
    const firedB = reducePokedexUrlState(s, { type: "debounceFire" });
    expect(firedB.navigateTo).toBe("/pokedex?q=b");
    s = firedB.state;

    // 2. Before q=b echoes back, type "bu", select Fire, and type "bul".
    s = reducePokedexUrlState(s, { type: "query", query: "bu" }).state;
    const toggledFire = reducePokedexUrlState(s, { type: "toggleType", pokemonType: "fire" });
    expect(toggledFire.navigateTo).toBe("/pokedex?q=bu&type=fire");
    s = toggledFire.state;
    s = reducePokedexUrlState(s, { type: "query", query: "bul" }).state;

    // 3. Delayed router delivers the stale q=b URL before debounce fires.
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, query: "b" },
      sort: "national",
    }).state;

    // 4. Debounce fires for "bul": type=fire MUST survive.
    const firedBul = reducePokedexUrlState(s, { type: "debounceFire" });
    expect(firedBul.navigateTo).toBe("/pokedex?q=bul&type=fire");
  });

  it("handles coalesced self-echoes, sticky-sort urlSort mismatches, no-op replaces, and subsequent genuine back-navigation", () => {
    let s = createPokedexUrlState(EMPTY_FILTERS, "national", "national");

    // No-op gen=null suppresses a redundant router.replace and leaves pendingSelfUrls empty.
    const noop = reducePokedexUrlState(s, { type: "gen", gen: null });
    expect(noop.navigateTo).toBeNull();
    expect(noop.state.pendingSelfUrls).toEqual([]);
    s = noop.state;

    // Emit q=b, then toggle Fire + switch sort to alphabetical (simulating
    // sticky localStorage sort now returning "alphabetical" when q=b echoes).
    s = reducePokedexUrlState(s, { type: "query", query: "b" }).state;
    s = reducePokedexUrlState(s, { type: "debounceFire" }).state;
    s = reducePokedexUrlState(s, { type: "toggleType", pokemonType: "fire" }).state;
    s = reducePokedexUrlState(s, { type: "sort", sort: "alphabetical" }).state;

    // Stale q=b echoes with sort="alphabetical" (from localStorage) but urlSort="national".
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, query: "b" },
      sort: "alphabetical",
      urlSort: "national",
    }).state;
    expect(s.filters.types).toEqual(["fire"]);
    expect(s.sort).toBe("alphabetical");

    // Router coalesces straight to the latest URL (/pokedex?q=b&type=fire&sort=alphabetical),
    // clearing both remaining pending self URLs.
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, query: "b", types: ["fire"] },
      sort: "alphabetical",
      urlSort: "alphabetical",
    }).state;
    expect(s.pendingSelfUrls).toEqual([]);

    // Now browser Back genuinely navigates to /pokedex?q=b -> MUST apply!
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, query: "b" },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.filters.types).toEqual([]);
    expect(s.sort).toBe("national");
  });

  it("serialises repeated gen 1 -> 2 -> 1 writes, settles cleanly on coalesced delivery, and applies a subsequent genuine Back to gen=2", () => {
    const h = createRouterHarness();

    // Emit gen 1, gen 2, then repeat gen 1 while [1, 2] is still in flight.
    expect(h.dispatch({ type: "gen", gen: 1 }).navigateTo).toBe("/pokedex?gen=1");
    expect(h.dispatch({ type: "gen", gen: 2 }).navigateTo).toBe("/pokedex?gen=2");
    const repeat1 = h.dispatch({ type: "gen", gen: 1 });
    expect(repeat1.navigateTo).toBeNull();
    expect(h.state.pendingSelfUrls).toEqual(["/pokedex?gen=1", "/pokedex?gen=2"]);
    expect(h.state.deferredSelfUrl).toBe("/pokedex?gen=1");

    // Router coalesces [1, 2] to final gen=2 -> drains queue and flushes deferred gen=1.
    const flushed = h.deliverAt(h.routerQueue.length - 1);
    expect(flushed.navigateTo).toBe("/pokedex?gen=1");
    expect(h.state.pendingSelfUrls).toEqual(["/pokedex?gen=1"]);
    expect(h.state.deferredSelfUrl).toBeNull();

    // Router delivers flushed gen=1 -> settled cleanly at gen=1.
    h.deliverAt(0);
    expect(h.state.pendingSelfUrls).toEqual([]);
    expect(h.state.filters.gen).toBe(1);
    expect(h.currentUrl).toBe("/pokedex?gen=1");

    // Genuine external Back navigation to gen=2 MUST apply (not be swallowed).
    h.deliverExternal({ ...EMPTY_FILTERS, gen: 2 }, "national");
    expect(h.state.filters.gen).toBe(2);
    expect(h.state.pendingSelfUrls).toEqual([]);

    // Typing "bul" and firing debounce MUST write /pokedex?q=bul&gen=2.
    h.dispatch({ type: "query", query: "bul" });
    const fired = h.dispatch({ type: "debounceFire" });
    expect(fired.navigateTo).toBe("/pokedex?q=bul&gen=2");
  });

  it("preserves type=fire when gen 1 -> 2 -> 1 delivers the first 1 before Fire is toggled and delayed 2 arrives", () => {
    const h = createRouterHarness();

    // Emit generations 1, 2, 1 (third write is serialised rather than duplicating gen=1).
    h.dispatch({ type: "gen", gen: 1 });
    h.dispatch({ type: "gen", gen: 2 });
    h.dispatch({ type: "gen", gen: 1 });
    expect(h.routerQueue).toEqual(["/pokedex?gen=1", "/pokedex?gen=2"]);

    // Deliver the first 1 (index 0): deferred gen=1 stays held while gen=2 is in flight.
    const afterFirst1 = h.deliverAt(0);
    expect(afterFirst1.navigateTo).toBeNull();
    expect(h.state.pendingSelfUrls).toEqual(["/pokedex?gen=2"]);
    expect(h.state.deferredSelfUrl).toBe("/pokedex?gen=1");

    // Toggle Fire: supersedes deferred gen=1 and emits /pokedex?type=fire&gen=1.
    const toggledFire = h.dispatch({ type: "toggleType", pokemonType: "fire" });
    expect(toggledFire.navigateTo).toBe("/pokedex?type=fire&gen=1");
    expect(h.state.deferredSelfUrl).toBeNull();

    // Deliver any remaining pre-Fire echoes from the router queue (gen=2).
    while (h.routerQueue.length > 1) {
      h.deliverAt(0);
    }

    // Type "bul" and fire debounce: type=fire MUST survive alongside gen=1.
    h.dispatch({ type: "query", query: "bul" });
    const fired = h.dispatch({ type: "debounceFire" });
    expect(fired.navigateTo).toBe("/pokedex?q=bul&type=fire&gen=1");
  });

  it("preserves type=fire when gen 1 -> 2 -> 1 -> 2 skips the first 1, delivers the first 2, toggles Fire, and remaining echoes arrive", () => {
    const h = createRouterHarness();

    // Emit generations 1, 2, 1, 2: the repeat 1 is deferred, then the repeat 2
    // matches the in-flight tail so no duplicate 1 or 2 enters the router queue.
    h.dispatch({ type: "gen", gen: 1 });
    h.dispatch({ type: "gen", gen: 2 });
    h.dispatch({ type: "gen", gen: 1 });
    const repeat2 = h.dispatch({ type: "gen", gen: 2 });
    expect(repeat2.navigateTo).toBeNull();
    expect(h.routerQueue).toEqual(["/pokedex?gen=1", "/pokedex?gen=2"]);
    expect(h.state.deferredSelfUrl).toBeNull();

    // Skip the first 1 (index 0) and deliver the first 2 (index 1), then toggle Fire.
    h.deliverAt(1);
    expect(h.routerQueue).toEqual([]);
    const toggledFire = h.dispatch({ type: "toggleType", pokemonType: "fire" });
    expect(toggledFire.navigateTo).toBe("/pokedex?type=fire&gen=2");

    // Deliver any remaining pre-Fire echoes (none remain because duplicates were serialised).
    while (h.routerQueue.length > 1) {
      h.deliverAt(0);
    }

    // Type "bul" and fire debounce: type=fire MUST survive alongside gen=2.
    h.dispatch({ type: "query", query: "bul" });
    const fired = h.dispatch({ type: "debounceFire" });
    expect(fired.navigateTo).toBe("/pokedex?q=bul&type=fire&gen=2");
  });

  it("serialises returning to syncedUrl while another write is in flight (gen 1 -> All Gens) so coalescing cannot wedge the queue", () => {
    const h = createRouterHarness();

    expect(h.dispatch({ type: "gen", gen: 1 }).navigateTo).toBe("/pokedex?gen=1");
    const reset = h.dispatch({ type: "gen", gen: null });
    expect(reset.navigateTo).toBeNull();
    expect(h.state.pendingSelfUrls).toEqual(["/pokedex?gen=1"]);
    expect(h.state.deferredSelfUrl).toBe("/pokedex");

    // Once gen=1 echoes, deferred /pokedex flushes and settles cleanly.
    const flushed = h.deliverAt(0);
    expect(flushed.navigateTo).toBe("/pokedex");
    h.deliverAt(0);
    expect(h.currentUrl).toBe("/pokedex");
    expect(h.state.pendingSelfUrls).toEqual([]);
    expect(h.state.deferredSelfUrl).toBeNull();
  });

  it("supersedes a deferred repeat cleanly when a newer unique target arrives (gen 1 -> 2 -> 1 -> 3)", () => {
    const h = createRouterHarness();

    h.dispatch({ type: "gen", gen: 1 });
    h.dispatch({ type: "gen", gen: 2 });
    h.dispatch({ type: "gen", gen: 1 });
    expect(h.state.deferredSelfUrl).toBe("/pokedex?gen=1");

    const gen3 = h.dispatch({ type: "gen", gen: 3 });
    expect(gen3.navigateTo).toBe("/pokedex?gen=3");
    expect(h.state.deferredSelfUrl).toBeNull();
    expect(h.state.pendingSelfUrls).toEqual(["/pokedex?gen=1", "/pokedex?gen=2", "/pokedex?gen=3"]);

    // Deliver all three echoes in order; none may clobber gen=3.
    h.drain(() => 0);
    expect(h.state.filters.gen).toBe(3);
    expect(h.state.pendingSelfUrls).toEqual([]);
    expect(h.currentUrl).toBe("/pokedex?gen=3");
  });
});

describe("reducePokedexUrlState - seeded interleaved search/filter/echo/unmount invariants", () => {
  const TYPES = ["fire", "water", "grass", "electric"] as const;
  const QUERIES = ["", "b", "bul", "pika", "フシギダネ", "char"] as const;
  const MASTERIES: readonly MasteryStatus[] = ["all", "new", "learning", "mastered"];
  const SORTS: readonly PokedexSortOrder[] = ["national", "alphabetical", "closest-to-mastery"];

  it("ignores delayed self-echoes while applying genuine external changes and never navigating after unmount across 300 seeded sequences", () => {
    let totalNavigations = 0;
    let unmountAfterPendingCount = 0;
    let filterCancelledDebounceCount = 0;
    let staleEchoIgnoredCount = 0;
    let deferredFlushCount = 0;
    let genuineExternalAppliedCount = 0;
    let collidingRestoreAppliedCount = 0;

    for (let seed = 1; seed <= 300; seed++) {
      const rng = mulberry32(seed * 7907);
      const h = createRouterHarness();
      let timerRemainingMs: number | null = null;
      let unmounted = false;

      // Independent reference oracle tracking the exact expected state.
      const oracle = {
        filters: { ...EMPTY_FILTERS, types: [] as string[] },
        sort: "national" as PokedexSortOrder,
        pending: false,
      };

      const steps = 18 + Math.floor(rng() * 18);
      for (let step = 0; step < steps; step++) {
        const roll = rng();

        if (roll < 0.22) {
          // Type in search box.
          const query = QUERIES[Math.floor(rng() * QUERIES.length)];
          const t = h.dispatch({ type: "query", query });
          expect(t.navigateTo).toBeNull();
          if (!unmounted) {
            expect(t.timer).toBe("schedule");
            timerRemainingMs = SEARCH_DEBOUNCE_MS;
            oracle.filters = { ...oracle.filters, query };
            oracle.pending = true;
          } else {
            expect(t.timer).toBe("none");
          }
        } else if (roll < 0.54) {
          // Immediate filter or sort change.
          const kind = Math.floor(rng() * 5);
          let action: PokedexUrlAction;
          const prevPending = oracle.pending;
          if (kind === 0) {
            const pokemonType = TYPES[Math.floor(rng() * TYPES.length)];
            action = { type: "toggleType", pokemonType };
            if (!unmounted) {
              const exists = oracle.filters.types.includes(pokemonType);
              oracle.filters = {
                ...oracle.filters,
                types: exists
                  ? oracle.filters.types.filter((x) => x !== pokemonType)
                  : [...oracle.filters.types, pokemonType],
              };
            }
          } else if (kind === 1) {
            const gen = rng() < 0.25 ? null : 1 + Math.floor(rng() * 9);
            action = { type: "gen", gen };
            if (!unmounted) oracle.filters = { ...oracle.filters, gen };
          } else if (kind === 2) {
            action = { type: "toggleForms" };
            if (!unmounted) {
              oracle.filters = {
                ...oracle.filters,
                hasAlternateForms: !oracle.filters.hasAlternateForms,
              };
            }
          } else if (kind === 3) {
            const masteryStatus = MASTERIES[Math.floor(rng() * MASTERIES.length)];
            action = { type: "mastery", masteryStatus };
            if (!unmounted) oracle.filters = { ...oracle.filters, masteryStatus };
          } else {
            const sort = SORTS[Math.floor(rng() * SORTS.length)];
            action = { type: "sort", sort };
            if (!unmounted) oracle.sort = sort;
          }

          const t = h.dispatch(action);
          if (unmounted) {
            expect(t.navigateTo).toBeNull();
            expect(t.timer).toBe("none");
          } else {
            if (prevPending) filterCancelledDebounceCount++;
            expect(t.timer).toBe("cancel");
            timerRemainingMs = null;
            oracle.pending = false;
            if (t.navigateTo !== null) {
              expect(t.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
              totalNavigations++;
            }
            expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
          }
        } else if (roll < 0.70 && h.routerQueue.length > 0 && !unmounted) {
          // Deliver a delayed (possibly coalesced) self-navigation echo from routerQueue,
          // choosing the delivery index completely independently of any tail match.
          const lastIdx = h.routerQueue.length - 1;
          const deliverIdx = rng() < 0.75 ? 0 : Math.floor(rng() * h.routerQueue.length);
          const isStale = deliverIdx < lastIdx || oracle.pending || h.state.deferredSelfUrl !== null;

          const t = h.deliverAt(deliverIdx);
          expect(t.timer).toBe("none");
          if (t.navigateTo !== null) {
            deferredFlushCount++;
            totalNavigations++;
          }
          // Stale or in-flight self-echo MUST NEVER clobber newer oracle state,
          // and queue consumption MUST match the exact remaining router queue.
          expect(h.state.filters).toEqual(oracle.filters);
          expect(h.state.sort).toBe(oracle.sort);
          expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
          if (isStale) staleEchoIgnoredCount++;
        } else if (roll < 0.80) {
          // History restore / external URL change, explicitly including
          // collisions with URLs currently in flight in `h.routerQueue`
          // (e.g. Back to gen=1 while [gen=1, gen=2] are pending).
          const collideWithPending = h.routerQueue.length > 0 && rng() < 0.5;
          let extFilters: PokedexFilters;
          let extSort: PokedexSortOrder;
          let isRestore = false;

          if (collideWithPending) {
            const collidingUrl = h.routerQueue[Math.floor(rng() * h.routerQueue.length)]!;
            const parsed = parseUrlParts(collidingUrl);
            extFilters = parsed.filters;
            extSort = parsed.sort;
            isRestore = true;
            collidingRestoreAppliedCount++;
          } else {
            extFilters = {
              query: QUERIES[Math.floor(rng() * QUERIES.length)],
              types: TYPES.filter(() => rng() < 0.3),
              gen: rng() < 0.5 ? null : 1 + Math.floor(rng() * 9),
              hasAlternateForms: rng() < 0.3,
              masteryStatus: MASTERIES[Math.floor(rng() * MASTERIES.length)],
            };
            extSort = SORTS[Math.floor(rng() * SORTS.length)];
            const extUrl = buildPokedexUrl(extFilters, extSort);
            if (h.routerQueue.includes(extUrl)) {
              isRestore = true;
              collidingRestoreAppliedCount++;
            }
          }

          applyExternalAndAssert(h, oracle, extFilters, extSort, { isRestore });
          genuineExternalAppliedCount++;
        } else if (roll < 0.93) {
          // Advance simulated clock by 50..200 ms.
          const dt = 50 + Math.floor(rng() * 151);
          if (timerRemainingMs !== null) {
            timerRemainingMs -= dt;
            if (timerRemainingMs <= 0) {
              timerRemainingMs = null;
              const t = h.dispatch({ type: "debounceFire" });
              if (unmounted) {
                expect(t.navigateTo).toBeNull();
              } else {
                expect(oracle.pending).toBe(true);
                oracle.pending = false;
                if (t.navigateTo !== null) {
                  expect(t.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
                  const parsed = parseUrlParts(t.navigateTo);
                  expect(parsed.filters).toEqual(oracle.filters);
                  expect(parsed.sort).toBe(oracle.sort);
                  totalNavigations++;
                }
                expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
              }
            }
          }
        } else if (!unmounted) {
          // Unmount (user tapped a tile or navigated away).
          if (timerRemainingMs !== null) unmountAfterPendingCount++;
          const t = h.dispatch({ type: "unmount" });
          expect(t.timer).toBe("cancel");
          expect(t.navigateTo).toBeNull();
          timerRemainingMs = null;
          unmounted = true;
          oracle.pending = false;
          expect(h.state.pendingSelfUrls).toEqual([]);
          expect(h.state.deferredSelfUrl).toBeNull();
        }
      }

      // Final settlement check: once any pending debounce fires and the router
      // drains all queued replaces (including any deferred flush), the browser
      // URL MUST converge to the exact latest oracle state.
      if (!unmounted) {
        if (timerRemainingMs !== null) {
          const t = h.dispatch({ type: "debounceFire" });
          if (t.navigateTo !== null) totalNavigations++;
        }
        h.drain((len) => Math.floor(rng() * len));
        expect(h.state.pendingSelfUrls).toEqual([]);
        expect(h.state.deferredSelfUrl).toBeNull();
        // When the last change was a genuine external URL while local query differed
        // and no subsequent action wrote the URL, `currentUrl` holds the external URL
        // with the external query; otherwise it matches oracle filters + sort.
        const settled = parseUrlParts(h.currentUrl);
        expect(settled.filters.types).toEqual(oracle.filters.types);
        expect(settled.filters.gen).toEqual(oracle.filters.gen);
        expect(settled.filters.hasAlternateForms).toBe(oracle.filters.hasAlternateForms);
        expect(settled.filters.masteryStatus).toBe(oracle.filters.masteryStatus);
        expect(settled.sort).toBe(oracle.sort);
      }
    }

    expect(totalNavigations).toBeGreaterThan(500);
    expect(filterCancelledDebounceCount).toBeGreaterThan(50);
    expect(unmountAfterPendingCount).toBeGreaterThan(20);
    expect(staleEchoIgnoredCount).toBeGreaterThan(100);
    expect(deferredFlushCount).toBeGreaterThan(0);
    expect(genuineExternalAppliedCount).toBeGreaterThan(100);
    expect(collidingRestoreAppliedCount).toBeGreaterThan(20);
  });

  it("treats Back history restore to gen=1 during pending [gen=1, gen=2] as a restore rather than a self-echo so typing bul writes ?q=bul&gen=1", () => {
    const h = createRouterHarness();

    // User clicks Gen 1 then Gen 2 before either router.replace echoes.
    expect(h.dispatch({ type: "gen", gen: 1 }).navigateTo).toBe("/pokedex?gen=1");
    expect(h.dispatch({ type: "gen", gen: 2 }).navigateTo).toBe("/pokedex?gen=2");
    expect(h.state.pendingSelfUrls).toEqual(["/pokedex?gen=1", "/pokedex?gen=2"]);

    // Browser Back restores /pokedex?gen=1 while [gen=1, gen=2] are pending.
    // Must clear cancelled gen=2 and commit gen=1 rather than treating gen=1 as an echo.
    const restored = h.deliverExternal(
      { ...EMPTY_FILTERS, gen: 1 },
      "national",
      { isRestore: true },
    );
    expect(restored.navigateTo).toBeNull();
    expect(h.state.filters.gen).toBe(1);
    expect(h.state.pendingSelfUrls).toEqual([]);
    expect(h.state.deferredSelfUrl).toBeNull();

    // Next search ("bul") must write ?q=bul&gen=1, NOT ?q=bul&gen=2.
    h.dispatch({ type: "query", query: "bul" });
    const fired = h.dispatch({ type: "debounceFire" });
    expect(fired.navigateTo).toBe("/pokedex?q=bul&gen=1");
  });

  it("classifies non-popstate history.pushState/replaceState collisions as restores while ignoring Next.js internal replaceState echoes and cross-route writes", () => {
    const baseHref = "https://example.test/pokedex";
    // External pushState (null or plain state) and Next.js <Link> pushState to /pokedex -> restore.
    expect(getExternalHistoryRestoreSearch("pushState", null, "/pokedex?gen=1", baseHref)).toBe("?gen=1");
    expect(getExternalHistoryRestoreSearch("pushState", { custom: 1 }, "/pokedex?gen=1", baseHref)).toBe("?gen=1");
    expect(getExternalHistoryRestoreSearch("pushState", { __NA: true }, "/pokedex", baseHref)).toBe("");
    // External replaceState (null or plain state) -> restore.
    expect(getExternalHistoryRestoreSearch("replaceState", null, "/pokedex?gen=1", baseHref)).toBe("?gen=1");
    expect(getExternalHistoryRestoreSearch("replaceState", { custom: 1 }, "?gen=1", baseHref)).toBe("?gen=1");
    // Next.js internal replaceState commits (__NA / _N) -> NOT a restore (delayed self-echoes stay ignored).
    expect(getExternalHistoryRestoreSearch("replaceState", { __NA: true }, "/pokedex?gen=1", baseHref)).toBeNull();
    expect(getExternalHistoryRestoreSearch("replaceState", { _N: true }, "/pokedex?gen=1", baseHref)).toBeNull();
    // Missing URL, cross-origin, malformed URL, or cross-route navigation -> ignored.
    expect(getExternalHistoryRestoreSearch("pushState", null, null, baseHref)).toBeNull();
    expect(getExternalHistoryRestoreSearch("pushState", null, undefined, baseHref)).toBeNull();
    expect(getExternalHistoryRestoreSearch("pushState", null, "/pokedex/25", baseHref)).toBeNull();
    expect(getExternalHistoryRestoreSearch("pushState", null, "https://other.test/pokedex?gen=1", baseHref)).toBeNull();
    expect(getExternalHistoryRestoreSearch("pushState", null, "http://[bad", baseHref)).toBeNull();

    // End-to-end non-popstate pushState(null, "", "/pokedex?gen=1") collision during pending [gen=1, gen=2].
    const h = createRouterHarness();
    expect(h.dispatch({ type: "gen", gen: 1 }).navigateTo).toBe("/pokedex?gen=1");
    expect(h.dispatch({ type: "gen", gen: 2 }).navigateTo).toBe("/pokedex?gen=2");
    const restoreSearch = getExternalHistoryRestoreSearch("pushState", null, "/pokedex?gen=1", baseHref);
    expect(restoreSearch).toBe("?gen=1");
    const parsed = parseUrlParts(`/pokedex${restoreSearch!}`);
    h.deliverExternal(parsed.filters, parsed.sort, { isRestore: true });
    expect(h.state.filters.gen).toBe(1);
    expect(h.state.pendingSelfUrls).toEqual([]);
    h.dispatch({ type: "query", query: "bul" });
    expect(h.dispatch({ type: "debounceFire" }).navigateTo).toBe("/pokedex?q=bul&gen=1");
  });

  it("handles high-density repeated-URL collisions with independent delivery indices across 200 seeded sequences", () => {
    const SMALL_GENS = [null, 1, 2, 3] as const;
    let deferredRepeatCount = 0;
    let deferredFlushCount = 0;
    let fireToggleDuringQueueCount = 0;
    let externalAfterSettleCount = 0;
    let collidingRestoreDuringQueueCount = 0;
    let nonPopstatePushCollisionCount = 0;

    for (let seed = 1; seed <= 200; seed++) {
      const rng = mulberry32(seed * 104729);
      const h = createRouterHarness();
      const recentUrls: string[] = [];

      const oracle = {
        filters: { ...EMPTY_FILTERS, types: [] as string[] },
        sort: "national" as PokedexSortOrder,
      };

      for (let step = 0; step < 36; step++) {
        const roll = rng();

        if (roll < 0.42) {
          // Rapidly toggle between a compact set of gens so repeated URLs such as
          // 1 -> 2 -> 1 and 1 -> 2 -> 1 -> 2 collide constantly.
          const gen = SMALL_GENS[Math.floor(rng() * SMALL_GENS.length)];
          oracle.filters = { ...oracle.filters, gen };
          const t = h.dispatch({ type: "gen", gen });
          if (t.navigateTo === null && h.state.deferredSelfUrl !== null) {
            deferredRepeatCount++;
          } else if (t.navigateTo !== null) {
            recentUrls.push(t.navigateTo);
          }
          expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
        } else if (roll < 0.56) {
          // Interleave toggling Fire mid-queue (covering both Karasu sequences).
          const hasFire = oracle.filters.types.includes("fire");
          oracle.filters = {
            ...oracle.filters,
            types: hasFire ? [] : ["fire"],
          };
          if (h.routerQueue.length > 0 || h.state.deferredSelfUrl !== null) {
            fireToggleDuringQueueCount++;
          }
          const t = h.dispatch({ type: "toggleType", pokemonType: "fire" });
          if (t.navigateTo === null && h.state.deferredSelfUrl !== null) {
            deferredRepeatCount++;
          }
          expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
        } else if (roll < 0.84 && h.routerQueue.length > 0) {
          // Choose delivery index strictly independently of the tail match.
          const deliverIdx = Math.floor(rng() * h.routerQueue.length);
          const t = h.deliverAt(deliverIdx);
          if (t.navigateTo !== null) {
            deferredFlushCount++;
          }
          expect(h.state.filters).toEqual(oracle.filters);
          expect(h.state.sort).toBe(oracle.sort);
          expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
        } else {
          // History restore (popstate Back/Forward) OR non-popstate external
          // history.pushState(null, "", targetUrl) / history.replaceState(null, "", targetUrl),
          // both while self-navigations are pending (explicitly colliding with an
          // in-flight URL in routerQueue) and after the queue has settled.
          const isPending = h.routerQueue.length > 0;
          const targetUrl = isPending
            ? h.routerQueue[Math.floor(rng() * h.routerQueue.length)]!
            : recentUrls.length > 0
              ? recentUrls.shift()!
              : buildPokedexUrl(
                  { ...EMPTY_FILTERS, gen: SMALL_GENS[Math.floor(rng() * SMALL_GENS.length)] },
                  "national",
                );
          if (!isPending && targetUrl === h.currentUrl) continue;

          const useNonPopstateHistoryWrite = isPending && rng() < 0.5;
          let isRestore = isPending;
          if (useNonPopstateHistoryWrite) {
            const method = rng() < 0.5 ? "pushState" : "replaceState";
            const detected = getExternalHistoryRestoreSearch(
              method,
              null,
              targetUrl,
              `https://example.test${h.currentUrl}`,
            );
            expect(detected).not.toBeNull();
            isRestore = detected !== null;
            nonPopstatePushCollisionCount++;
          }

          const { filters: extFilters, sort: extSort } = parseUrlParts(targetUrl);
          applyExternalAndAssert(h, oracle, extFilters, extSort, { isRestore });
          if (isPending) {
            collidingRestoreDuringQueueCount++;
          } else {
            externalAfterSettleCount++;
          }

          // Follow with typing "bul" and firing debounce to prove the restored
          // URL survives into the next emitted URL rather than a cancelled pending write.
          h.dispatch({ type: "query", query: "bul" });
          oracle.filters = { ...oracle.filters, query: "bul" };
          const fired = h.dispatch({ type: "debounceFire" });
          if (fired.navigateTo !== null) {
            expect(fired.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
          }
          expect(h.state.pendingSelfUrls).toEqual(h.routerQueue);
        }
      }

      // Drain remaining router queue with independent random delivery indices
      // and verify final convergence to oracle filters + sort.
      h.drain((len) => Math.floor(rng() * len));
      expect(h.state.pendingSelfUrls).toEqual([]);
      expect(h.state.deferredSelfUrl).toBeNull();
      const settled = parseUrlParts(h.currentUrl);
      expect(settled.filters.types).toEqual(oracle.filters.types);
      expect(settled.filters.gen).toEqual(oracle.filters.gen);
      expect(settled.sort).toBe(oracle.sort);
    }

    expect(deferredRepeatCount).toBeGreaterThan(200);
    expect(deferredFlushCount).toBeGreaterThan(100);
    expect(fireToggleDuringQueueCount).toBeGreaterThan(100);
    expect(externalAfterSettleCount).toBeGreaterThan(20);
    expect(collidingRestoreDuringQueueCount).toBeGreaterThan(50);
    expect(nonPopstatePushCollisionCount).toBeGreaterThan(20);
  });
});
