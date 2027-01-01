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
};

export type PokedexUrlAction =
  | { type: "query"; query: string }
  | { type: "toggleType"; pokemonType: string }
  | { type: "gen"; gen: number | null }
  | { type: "toggleForms" }
  | { type: "mastery"; masteryStatus: MasteryStatus }
  | { type: "sort"; sort: PokedexSortOrder }
  | { type: "debounceFire" }
  | { type: "syncExternal"; filters: PokedexFilters; sort: PokedexSortOrder }
  | { type: "mount" }
  | { type: "unmount" };

export type PokedexUrlTransition = {
  state: PokedexUrlState;
  navigateTo: string | null;
  timer: "schedule" | "cancel" | "none";
};

export function createPokedexUrlState(
  filters: PokedexFilters,
  sort: PokedexSortOrder,
): PokedexUrlState {
  return {
    filters: { ...filters, types: [...filters.types] },
    sort,
    pendingQuery: false,
    mounted: true,
  };
}

/**
 * Pure state machine for Pokédex URL synchronisation (#2345).
 *
 * Invariants:
 *   - Typing updates `filters.query` and schedules a 150 ms debounce.
 *   - Any immediate filter or sort action cancels a pending debounce and commits
 *     the latest typed query together with the new filter/sort in one URL replace.
 *   - When the debounce fires, it builds the URL from the latest state (including
 *     any external URL updates that arrived mid-debounce).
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
      state: { ...state, mounted: false, pendingQuery: false },
      navigateTo: null,
      timer: "cancel",
    };
  }

  if (action.type === "syncExternal") {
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
    const next: PokedexUrlState = { ...state, pendingQuery: false };
    return {
      state: next,
      navigateTo: buildPokedexUrl(next.filters, next.sort),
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

  const next: PokedexUrlState = {
    ...state,
    filters: nextFilters,
    sort: nextSort,
    pendingQuery: false,
  };

  return {
    state: next,
    navigateTo: buildPokedexUrl(next.filters, next.sort),
    timer: "cancel",
  };
}
