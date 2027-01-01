import type { MasteryStatus, PokedexFilters } from "@/lib/pokemon/filter";
import type { PokedexSortOrder } from "@/lib/pokedex/sort";

/** Debounce interval (ms) before Pokédex search input updates the URL. */
export const SEARCH_DEBOUNCE_MS = 150;

/**
 * Pure URL builder for Pokédex filter and sort state.
 * Default values are omitted so an unfiltered national view maps to `/pokedex`.
 */
export function buildPokedexUrl(filters: PokedexFilters, sort: PokedexSortOrder): string {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.types.length > 0) params.set("type", filters.types.join(","));
  if (filters.gen !== null) params.set("gen", String(filters.gen));
  if (filters.hasAlternateForms) params.set("forms", "1");
  if (filters.masteryStatus !== "all") params.set("mastery", filters.masteryStatus);
  if (sort !== "national") params.set("sort", sort);
  const qs = params.toString();
  return qs ? `/pokedex?${qs}` : "/pokedex";
}

export type PokedexUrlState = {
  filters: PokedexFilters;
  sort: PokedexSortOrder;
  pendingQuery: boolean;
  mounted: boolean;
  /** Canonical URL most recently observed from the router (`searchParams`). */
  syncedUrl: string;
  /**
   * Ordered FIFO queue of URLs emitted by our own `router.replace` calls that
   * have not yet echoed back via `syncExternal`. Distinguishes stale
   * self-navigation echoes from genuine external URL changes.
   */
  pendingSelfUrls: readonly string[];
};

export type PokedexUrlAction =
  | { type: "query"; query: string }
  | { type: "toggleType"; pokemonType: string }
  | { type: "gen"; gen: number | null }
  | { type: "toggleForms" }
  | { type: "mastery"; masteryStatus: MasteryStatus }
  | { type: "sort"; sort: PokedexSortOrder }
  | { type: "debounceFire" }
  | {
      type: "syncExternal";
      filters: PokedexFilters;
      sort: PokedexSortOrder;
      /** Raw sort parsed directly from `searchParams` (without localStorage fallback). */
      urlSort?: PokedexSortOrder;
    }
  | { type: "mount" }
  | { type: "unmount" };

export type PokedexUrlTransition = {
  state: PokedexUrlState;
  navigateTo: string | null;
  timer: "schedule" | "cancel" | "none";
};

function enqueueSelfUrl(state: PokedexUrlState, nextUrl: string): readonly string[] {
  const lastExpected =
    state.pendingSelfUrls.length > 0
      ? state.pendingSelfUrls[state.pendingSelfUrls.length - 1]
      : state.syncedUrl;
  if (nextUrl === lastExpected) return state.pendingSelfUrls;
  return [...state.pendingSelfUrls, nextUrl];
}

export function createPokedexUrlState(
  filters: PokedexFilters,
  sort: PokedexSortOrder,
  urlSort: PokedexSortOrder = sort,
): PokedexUrlState {
  return {
    filters: { ...filters, types: [...filters.types] },
    sort,
    pendingQuery: false,
    mounted: true,
    syncedUrl: buildPokedexUrl(filters, urlSort),
    pendingSelfUrls: [],
  };
}

/**
 * Pure state machine for Pokédex URL synchronisation (#2345).
 *
 * Invariants:
 *   - Typing updates `filters.query` and schedules a 150 ms debounce.
 *   - Any immediate filter or sort action cancels a pending debounce and commits
 *     the latest typed query together with the new filter/sort in one URL replace.
 *   - Delayed echoes of our own earlier `router.replace` calls (tracked in
 *     `pendingSelfUrls`) are consumed without overwriting newer local state,
 *     while genuine external URL changes still synchronise cleanly.
 *   - When the debounce fires, it builds the URL from the latest state (including
 *     any genuine external URL updates that arrived mid-debounce).
 *   - Unmounting cancels any pending debounce and suppresses all further navigations.
 */
export function reducePokedexUrlState(
  state: PokedexUrlState,
  action: PokedexUrlAction,
): PokedexUrlTransition {
  if (action.type === "mount") {
    return {
      state: { ...state, mounted: true },
      navigateTo: null,
      timer: "none",
    };
  }

  if (action.type === "unmount") {
    return {
      state: { ...state, mounted: false, pendingQuery: false, pendingSelfUrls: [] },
      navigateTo: null,
      timer: "cancel",
    };
  }

  if (action.type === "syncExternal") {
    const incomingUrl = buildPokedexUrl(action.filters, action.urlSort ?? action.sort);
    const lastIdx = state.pendingSelfUrls.length - 1;
    // If the incoming URL matches the latest emitted self-navigation, consume
    // the entire pending queue (so coalesced repeated URLs such as [1, 2, 1]
    // settling on final 1 do not leave stale [2, 1] entries behind). Otherwise
    // match the earliest occurrence so ordered echoes (e.g. [1, 2, 1, 3]) stay
    // aligned without dropping intermediate echoes.
    const matchIdx =
      lastIdx >= 0 && state.pendingSelfUrls[lastIdx] === incomingUrl
        ? lastIdx
        : state.pendingSelfUrls.indexOf(incomingUrl);
    if (matchIdx !== -1) {
      // Stale or current self-navigation echo from an earlier router.replace:
      // consume this entry (and any earlier coalesced entries) without
      // overwriting newer local filter/sort/query state.
      return {
        state: {
          ...state,
          syncedUrl: incomingUrl,
          pendingSelfUrls: state.pendingSelfUrls.slice(matchIdx + 1),
        },
        navigateTo: null,
        timer: "none",
      };
    }

    return {
      state: {
        ...state,
        filters: {
          ...action.filters,
          types: [...action.filters.types],
          // Local query is seeded once on mount and stays authoritative for
          // typing so an external URL update does not erase an in-progress search.
          query: state.filters.query,
        },
        sort: action.sort,
        syncedUrl: incomingUrl,
        pendingSelfUrls: [],
      },
      navigateTo: null,
      timer: "none",
    };
  }

  if (!state.mounted) {
    return { state, navigateTo: null, timer: "none" };
  }

  if (action.type === "query") {
    return {
      state: {
        ...state,
        filters: { ...state.filters, query: action.query },
        pendingQuery: true,
      },
      navigateTo: null,
      timer: "schedule",
    };
  }

  if (action.type === "debounceFire") {
    if (!state.pendingQuery) {
      return { state, navigateTo: null, timer: "none" };
    }
    const navigateTo = buildPokedexUrl(state.filters, state.sort);
    const next: PokedexUrlState = {
      ...state,
      pendingQuery: false,
      pendingSelfUrls: enqueueSelfUrl(state, navigateTo),
    };
    return {
      state: next,
      navigateTo,
      timer: "none",
    };
  }

  let nextFilters = state.filters;
  let nextSort = state.sort;

  switch (action.type) {
    case "toggleType": {
      const exists = state.filters.types.includes(action.pokemonType);
      const types = exists
        ? state.filters.types.filter((t) => t !== action.pokemonType)
        : [...state.filters.types, action.pokemonType];
      nextFilters = { ...state.filters, types };
      break;
    }
    case "gen":
      nextFilters = { ...state.filters, gen: action.gen };
      break;
    case "toggleForms":
      nextFilters = { ...state.filters, hasAlternateForms: !state.filters.hasAlternateForms };
      break;
    case "mastery":
      nextFilters = { ...state.filters, masteryStatus: action.masteryStatus };
      break;
    case "sort":
      nextSort = action.sort;
      break;
  }

  const navigateTo = buildPokedexUrl(nextFilters, nextSort);
  const next: PokedexUrlState = {
    ...state,
    filters: nextFilters,
    sort: nextSort,
    pendingQuery: false,
    pendingSelfUrls: enqueueSelfUrl(state, navigateTo),
  };

  return {
    state: next,
    navigateTo,
    timer: "cancel",
  };
}
