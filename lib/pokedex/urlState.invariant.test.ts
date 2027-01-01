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
});

describe("reducePokedexUrlState - 300-seed interleaved search/filter/unmount invariants", () => {
  const TYPES = ["fire", "water", "grass", "electric"] as const;
  const QUERIES = ["", "b", "bul", "pika", "フシギダネ", "char"] as const;
  const MASTERIES: readonly MasteryStatus[] = ["all", "new", "learning", "mastered"];
  const SORTS: readonly PokedexSortOrder[] = ["national", "alphabetical", "closest-to-mastery"];

  it("never overwrites a newer filter/sort change and never navigates after unmount across 300 seeded sequences", () => {
    let totalNavigations = 0;
    let unmountAfterPendingCount = 0;
    let filterCancelledDebounceCount = 0;

    for (let seed = 1; seed <= 300; seed++) {
      const rng = mulberry32(seed * 7907);

      let state = createPokedexUrlState(EMPTY_FILTERS, "national");
      let timerRemainingMs: number | null = null;
      let unmounted = false;

      // Independent reference oracle tracking the exact expected state.
      const oracle = {
        filters: { ...EMPTY_FILTERS, types: [] as string[] },
        sort: "national" as PokedexSortOrder,
        pending: false,
      };

      const steps = 15 + Math.floor(rng() * 16);
      for (let step = 0; step < steps; step++) {
        const roll = rng();

        if (roll < 0.25) {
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
        } else if (roll < 0.65) {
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
            totalNavigations++;
          }
        } else if (roll < 0.78) {
          // External URL sync (e.g. searchParams updated).
          const extFilters: PokedexFilters = {
            query: QUERIES[Math.floor(rng() * QUERIES.length)],
            types: TYPES.filter(() => rng() < 0.3),
            gen: rng() < 0.5 ? null : 1 + Math.floor(rng() * 9),
            hasAlternateForms: rng() < 0.3,
            masteryStatus: MASTERIES[Math.floor(rng() * MASTERIES.length)],
          };
          const extSort = SORTS[Math.floor(rng() * SORTS.length)];
          const t = reducePokedexUrlState(state, {
            type: "syncExternal",
            filters: extFilters,
            sort: extSort,
          });
          state = t.state;
          expect(t.navigateTo).toBeNull();
          expect(t.timer).toBe("none");
          oracle.filters = { ...extFilters, query: oracle.filters.query };
          oracle.sort = extSort;
        } else if (roll < 0.92) {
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
  });
});
