/**
 * Deterministic seeded property and invariant tests for Pokédex URL state
 * synchronisation (`lib/pokedex/urlState.ts`, #2345).
 */
import { describe, it, expect } from "vitest";
import {
  buildPokedexUrl,
  createPokedexUrlState,
  reducePokedexUrlState,
  SEARCH_DEBOUNCE_MS,
  type PokedexUrlAction,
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

    // No-op gen=null emits /pokedex without leaving an un-popped self URL.
    const noop = reducePokedexUrlState(s, { type: "gen", gen: null });
    expect(noop.navigateTo).toBe("/pokedex");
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

  it("drains repeated self-URL queue on final coalesced delivery (gen 1 -> 2 -> 1) so genuine gen 2 navigation applies", () => {
    let s = createPokedexUrlState(EMPTY_FILTERS, "national");

    // Emit gen 1, gen 2, gen 1 before router delivers any echo.
    s = reducePokedexUrlState(s, { type: "gen", gen: 1 }).state;
    s = reducePokedexUrlState(s, { type: "gen", gen: 2 }).state;
    s = reducePokedexUrlState(s, { type: "gen", gen: 1 }).state;
    expect(s.pendingSelfUrls).toEqual(["/pokedex?gen=1", "/pokedex?gen=2", "/pokedex?gen=1"]);

    // Router coalesces intermediate states and delivers only the final gen=1.
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, gen: 1 },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.pendingSelfUrls).toEqual([]);
    expect(s.filters.gen).toBe(1);

    // Genuine external navigation to gen=2 MUST NOT be swallowed as a stale echo.
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, gen: 2 },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.filters.gen).toBe(2);
    expect(s.pendingSelfUrls).toEqual([]);

    // Typing "bul" and firing debounce MUST write /pokedex?q=bul&gen=2.
    s = reducePokedexUrlState(s, { type: "query", query: "bul" }).state;
    const fired = reducePokedexUrlState(s, { type: "debounceFire" });
    expect(fired.navigateTo).toBe("/pokedex?q=bul&gen=2");
  });

  it("preserves ordered echoes when a repeated URL appears before a newer final target (gen 1 -> 2 -> 1 -> 3)", () => {
    let s = createPokedexUrlState(EMPTY_FILTERS, "national");

    s = reducePokedexUrlState(s, { type: "gen", gen: 1 }).state;
    s = reducePokedexUrlState(s, { type: "gen", gen: 2 }).state;
    s = reducePokedexUrlState(s, { type: "gen", gen: 1 }).state;
    s = reducePokedexUrlState(s, { type: "gen", gen: 3 }).state;
    expect(s.pendingSelfUrls).toEqual([
      "/pokedex?gen=1",
      "/pokedex?gen=2",
      "/pokedex?gen=1",
      "/pokedex?gen=3",
    ]);

    // Deliver all four echoes in order; none may clobber gen=3.
    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, gen: 1 },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.filters.gen).toBe(3);
    expect(s.pendingSelfUrls).toEqual(["/pokedex?gen=2", "/pokedex?gen=1", "/pokedex?gen=3"]);

    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, gen: 2 },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.filters.gen).toBe(3);
    expect(s.pendingSelfUrls).toEqual(["/pokedex?gen=1", "/pokedex?gen=3"]);

    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, gen: 1 },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.filters.gen).toBe(3);
    expect(s.pendingSelfUrls).toEqual(["/pokedex?gen=3"]);

    s = reducePokedexUrlState(s, {
      type: "syncExternal",
      filters: { ...EMPTY_FILTERS, gen: 3 },
      sort: "national",
      urlSort: "national",
    }).state;
    expect(s.filters.gen).toBe(3);
    expect(s.pendingSelfUrls).toEqual([]);
  });
});

describe("reducePokedexUrlState - 300-seed interleaved search/filter/echo/unmount invariants", () => {
  const TYPES = ["fire", "water", "grass", "electric"] as const;
  const QUERIES = ["", "b", "bul", "pika", "フシギダネ", "char"] as const;
  const MASTERIES: readonly MasteryStatus[] = ["all", "new", "learning", "mastered"];
  const SORTS: readonly PokedexSortOrder[] = ["national", "alphabetical", "closest-to-mastery"];

  it("ignores delayed self-echoes while applying genuine external changes and never navigating after unmount across 300 seeded sequences", () => {
    let totalNavigations = 0;
    let unmountAfterPendingCount = 0;
    let filterCancelledDebounceCount = 0;
    let staleEchoIgnoredCount = 0;
    let genuineExternalAppliedCount = 0;

    for (let seed = 1; seed <= 300; seed++) {
      const rng = mulberry32(seed * 7907);

      let state = createPokedexUrlState(EMPTY_FILTERS, "national");
      let timerRemainingMs: number | null = null;
      let unmounted = false;

      // Simulated delayed Next.js App Router queue of emitted self-navigation URLs.
      let routerQueue: string[] = [];
      let routerCurrentUrl = "/pokedex";

      const recordRouterReplace = (url: string) => {
        const tail = routerQueue.length > 0 ? routerQueue[routerQueue.length - 1] : routerCurrentUrl;
        if (url !== tail) {
          routerQueue.push(url);
        }
      };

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
          const t = reducePokedexUrlState(state, { type: "query", query });
          state = t.state;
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

          const t = reducePokedexUrlState(state, action);
          state = t.state;
          if (unmounted) {
            expect(t.navigateTo).toBeNull();
            expect(t.timer).toBe("none");
          } else {
            if (prevPending) filterCancelledDebounceCount++;
            expect(t.timer).toBe("cancel");
            timerRemainingMs = null;
            oracle.pending = false;
            expect(t.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
            recordRouterReplace(t.navigateTo!);
            expect(state.pendingSelfUrls).toEqual(routerQueue);
            totalNavigations++;
          }
        } else if (roll < 0.70 && routerQueue.length > 0 && !unmounted) {
          // Deliver a delayed (possibly coalesced) self-navigation echo from routerQueue.
          const lastIdx = routerQueue.length - 1;
          const tailUrl = routerQueue[lastIdx]!;
          let deliverIdx = rng() < 0.75 ? 0 : Math.floor(rng() * routerQueue.length);
          // Delivering an earlier duplicate of the final URL is indistinguishable
          // from a coalesced delivery of that final URL; deliver the final index
          // in that case, and for intermediate non-tail duplicates deliver their
          // earliest occurrence to match FIFO ordered echo semantics.
          if (routerQueue[deliverIdx] === tailUrl) {
            deliverIdx = lastIdx;
          } else {
            deliverIdx = routerQueue.indexOf(routerQueue[deliverIdx]!);
          }
          const echoedUrl = routerQueue[deliverIdx]!;
          const isStale = deliverIdx < lastIdx || oracle.pending;
          routerQueue = routerQueue.slice(deliverIdx + 1);
          routerCurrentUrl = echoedUrl;

          const parsedUrl = new URL(`https://example.test${echoedUrl}`);
          const echoedFilters = parseFilters(parsedUrl.searchParams);
          const echoedSort = parseSort(parsedUrl.searchParams.get("sort"));

          const t = reducePokedexUrlState(state, {
            type: "syncExternal",
            filters: echoedFilters,
            sort: echoedSort,
            urlSort: echoedSort,
          });
          state = t.state;
          expect(t.navigateTo).toBeNull();
          expect(t.timer).toBe("none");
          // Stale or in-flight self-echo MUST NEVER clobber newer oracle state,
          // and queue consumption MUST match the exact remaining router queue.
          expect(state.filters).toEqual(oracle.filters);
          expect(state.sort).toBe(oracle.sort);
          expect(state.pendingSelfUrls).toEqual(routerQueue);
          if (isStale) staleEchoIgnoredCount++;
        } else if (roll < 0.80) {
          // Genuine external URL change (guaranteed distinct from any in-flight self-navigation).
          let extFilters: PokedexFilters;
          let extSort: PokedexSortOrder;
          let extUrl: string;
          let attempts = 0;
          do {
            extFilters = {
              query: QUERIES[Math.floor(rng() * QUERIES.length)],
              types: TYPES.filter(() => rng() < 0.3),
              gen: rng() < 0.5 ? null : 1 + Math.floor(rng() * 9),
              hasAlternateForms: rng() < 0.3,
              masteryStatus: MASTERIES[Math.floor(rng() * MASTERIES.length)],
            };
            extSort = SORTS[Math.floor(rng() * SORTS.length)];
            extUrl = buildPokedexUrl(extFilters, extSort);
            attempts += 1;
          } while (routerQueue.includes(extUrl) && attempts < 10);

          if (!routerQueue.includes(extUrl)) {
            const t = reducePokedexUrlState(state, {
              type: "syncExternal",
              filters: extFilters,
              sort: extSort,
              urlSort: extSort,
            });
            state = t.state;
            expect(t.navigateTo).toBeNull();
            expect(t.timer).toBe("none");
            routerQueue = [];
            routerCurrentUrl = extUrl;
            oracle.filters = { ...extFilters, query: oracle.filters.query };
            oracle.sort = extSort;
            expect(state.filters).toEqual(oracle.filters);
            expect(state.sort).toBe(oracle.sort);
            expect(state.pendingSelfUrls).toEqual([]);
            genuineExternalAppliedCount++;
          }
        } else if (roll < 0.93) {
          // Advance simulated clock by 50..200 ms.
          const dt = 50 + Math.floor(rng() * 151);
          if (timerRemainingMs !== null) {
            timerRemainingMs -= dt;
            if (timerRemainingMs <= 0) {
              timerRemainingMs = null;
              const t = reducePokedexUrlState(state, { type: "debounceFire" });
              state = t.state;
              if (unmounted) {
                expect(t.navigateTo).toBeNull();
              } else {
                expect(oracle.pending).toBe(true);
                oracle.pending = false;
                expect(t.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
                recordRouterReplace(t.navigateTo!);
                expect(state.pendingSelfUrls).toEqual(routerQueue);
                // Round-trip URL check: parsed URL must match oracle state byte-for-byte.
                const url = new URL(`https://example.test${t.navigateTo!}`);
                expect(parseFilters(url.searchParams)).toEqual(oracle.filters);
                expect(parseSort(url.searchParams.get("sort"))).toBe(oracle.sort);
                totalNavigations++;
              }
            }
          }
        } else if (!unmounted) {
          // Unmount (user tapped a tile or navigated away).
          if (timerRemainingMs !== null) unmountAfterPendingCount++;
          const t = reducePokedexUrlState(state, { type: "unmount" });
          state = t.state;
          expect(t.timer).toBe("cancel");
          expect(t.navigateTo).toBeNull();
          timerRemainingMs = null;
          unmounted = true;
          oracle.pending = false;
          routerQueue = [];
          expect(state.pendingSelfUrls).toEqual([]);
        }
      }

      // Final settlement check: if still mounted with a pending query, firing
      // the debounce must emit the exact latest oracle URL.
      if (!unmounted && timerRemainingMs !== null) {
        const t = reducePokedexUrlState(state, { type: "debounceFire" });
        expect(t.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
        totalNavigations++;
      }
    }

    expect(totalNavigations).toBeGreaterThan(500);
    expect(filterCancelledDebounceCount).toBeGreaterThan(50);
    expect(unmountAfterPendingCount).toBeGreaterThan(20);
    expect(staleEchoIgnoredCount).toBeGreaterThan(100);
    expect(genuineExternalAppliedCount).toBeGreaterThan(100);
  });

  it("handles high-density repeated-URL collisions and queue consumption across 200 seeded sequences", () => {
    const SMALL_GENS = [null, 1, 2, 3] as const;
    let coalescedTailCollisionCount = 0;
    let orderedDuplicateEchoCount = 0;
    let externalToSupersededUrlCount = 0;

    for (let seed = 1; seed <= 200; seed++) {
      const rng = mulberry32(seed * 104729);
      let state = createPokedexUrlState(EMPTY_FILTERS, "national");
      let routerQueue: string[] = [];
      let routerCurrentUrl = "/pokedex";
      let supersededUrls: string[] = [];

      const oracle = {
        filters: { ...EMPTY_FILTERS, types: [] as string[] },
        sort: "national" as PokedexSortOrder,
      };

      const recordReplace = (url: string) => {
        const tail = routerQueue.length > 0 ? routerQueue[routerQueue.length - 1] : routerCurrentUrl;
        if (url !== tail) {
          routerQueue.push(url);
        }
      };

      for (let step = 0; step < 30; step++) {
        const roll = rng();

        if (roll < 0.50) {
          // Rapidly toggle between a compact set of gens so repeated URLs
          // like [gen=1, gen=2, gen=1] and [gen=1, gen=2, gen=1, gen=3] collide often.
          const gen = SMALL_GENS[Math.floor(rng() * SMALL_GENS.length)];
          oracle.filters = { ...oracle.filters, gen };
          const t = reducePokedexUrlState(state, { type: "gen", gen });
          state = t.state;
          expect(t.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
          recordReplace(t.navigateTo!);
          expect(state.pendingSelfUrls).toEqual(routerQueue);
        } else if (roll < 0.80 && routerQueue.length > 0) {
          const lastIdx = routerQueue.length - 1;
          const tailUrl = routerQueue[lastIdx]!;
          const hasTailDuplicate = routerQueue.indexOf(tailUrl) < lastIdx;
          const hasEarlierDuplicate = routerQueue.some(
            (url, idx) => idx < lastIdx && url !== tailUrl && routerQueue.indexOf(url, idx + 1) !== -1,
          );

          let deliverIdx: number;
          if (hasTailDuplicate && rng() < 0.8) {
            // Coalesce straight to the repeated final URL (e.g. [1, 2, 1] -> final 1).
            deliverIdx = lastIdx;
            coalescedTailCollisionCount++;
            supersededUrls = routerQueue.slice(0, lastIdx).filter((u) => u !== tailUrl);
          } else if (hasEarlierDuplicate && routerQueue[0] !== tailUrl) {
            // Ordered head echo while an earlier URL repeats before a distinct tail (e.g. [1, 2, 1, 3]).
            deliverIdx = 0;
            orderedDuplicateEchoCount++;
          } else {
            deliverIdx = rng() < 0.5 ? 0 : lastIdx;
            if (routerQueue[deliverIdx] === tailUrl) deliverIdx = lastIdx;
            else deliverIdx = routerQueue.indexOf(routerQueue[deliverIdx]!);
          }

          const echoedUrl = routerQueue[deliverIdx]!;
          routerQueue = routerQueue.slice(deliverIdx + 1);
          routerCurrentUrl = echoedUrl;

          const parsed = new URL(`https://example.test${echoedUrl}`);
          const t = reducePokedexUrlState(state, {
            type: "syncExternal",
            filters: parseFilters(parsed.searchParams),
            sort: parseSort(parsed.searchParams.get("sort")),
            urlSort: parseSort(parsed.searchParams.get("sort")),
          });
          state = t.state;
          expect(state.filters).toEqual(oracle.filters);
          expect(state.sort).toBe(oracle.sort);
          expect(state.pendingSelfUrls).toEqual(routerQueue);
        } else if (routerQueue.length === 0) {
          // Genuine external navigation, preferentially targeting a previously
          // superseded URL (e.g. gen=2 right after [1, 2, 1] settled on 1).
          const targetUrl =
            supersededUrls.length > 0
              ? supersededUrls.shift()!
              : buildPokedexUrl(
                  { ...EMPTY_FILTERS, gen: SMALL_GENS[Math.floor(rng() * SMALL_GENS.length)] },
                  "national",
                );
          if (targetUrl === routerCurrentUrl) continue;

          const parsed = new URL(`https://example.test${targetUrl}`);
          const extFilters = parseFilters(parsed.searchParams);
          const extSort = parseSort(parsed.searchParams.get("sort"));

          const t = reducePokedexUrlState(state, {
            type: "syncExternal",
            filters: extFilters,
            sort: extSort,
            urlSort: extSort,
          });
          state = t.state;
          routerCurrentUrl = targetUrl;
          oracle.filters = { ...extFilters, query: oracle.filters.query };
          oracle.sort = extSort;
          expect(state.filters).toEqual(oracle.filters);
          expect(state.sort).toBe(oracle.sort);
          expect(state.pendingSelfUrls).toEqual([]);
          externalToSupersededUrlCount++;

          // Follow with typing "bul" and firing debounce to prove the external
          // gen survives into the next emitted URL.
          const q = reducePokedexUrlState(state, { type: "query", query: "bul" });
          state = q.state;
          oracle.filters = { ...oracle.filters, query: "bul" };
          const fired = reducePokedexUrlState(state, { type: "debounceFire" });
          state = fired.state;
          expect(fired.navigateTo).toBe(buildPokedexUrl(oracle.filters, oracle.sort));
          recordReplace(fired.navigateTo!);
          expect(state.pendingSelfUrls).toEqual(routerQueue);
        }
      }
    }

    expect(coalescedTailCollisionCount).toBeGreaterThan(100);
    expect(orderedDuplicateEchoCount).toBeGreaterThan(50);
    expect(externalToSupersededUrlCount).toBeGreaterThan(100);
  });
});
