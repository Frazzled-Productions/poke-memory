import type { MasteryStatus, PokedexFilters } from "@/lib/pokemon/filter";
import type { PokedexSortOrder } from "@/lib/pokedex/sort";

/** Debounce interval (ms) before Pokédex search input updates the URL. */
export const SEARCH_DEBOUNCE_MS = 150;

function isNextInternalHistoryState(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const rec = data as Record<string, unknown>;
  return Boolean(rec.__NA || rec._N);
}

/**
 * Classifies a `window.history.pushState` / `replaceState` call while
 * `PokedexFiltered` is mounted (#2345).
 *
 * `PokedexFiltered` only emits `router.replace`, which Next.js commits via
 * `replaceState({ __NA: true, ... })`. Every same-route `pushState` (external
 * `history.pushState`, `<Link>`, `router.push`) and every external
 * `replaceState` (without Next.js's internal `__NA`/`_N` marker) preempts
 * in-flight self-navigations in Next.js's action queue and returns the target
 * search string so the state machine treats it as a restore (`isRestore: true`).
 * Returns `null` for Next.js's own `replaceState` commits and cross-route writes.
 */
export function getExternalHistoryRestoreSearch(
  method: "pushState" | "replaceState",
  data: unknown,
  url: string | URL | null | undefined,
  currentHref: string,
): string | null {
  if (url === undefined || url === null) return null;
  if (method === "replaceState" && isNextInternalHistoryState(data)) return null;
  try {
    const current = new URL(currentHref);
    const resolved = new URL(String(url), current);
    if (resolved.origin !== current.origin) return null;
    if (resolved.pathname !== current.pathname && resolved.pathname !== "/pokedex") {
      return null;
    }
    return resolved.search;
  } catch {
    return null;
  }
}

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
   * Ordered FIFO queue of unique URLs emitted by our own `router.replace` calls
   * that have not yet echoed back via `syncExternal`. Ambiguous repeat writes
   * are serialised via `deferredSelfUrl` rather than enqueuing duplicates, so
   * every entry in `pendingSelfUrls` is unique and `indexOf` is always
   * unambiguous regardless of router coalescing or delivery order.
   */
  pendingSelfUrls: readonly string[];
  /**
   * Desired URL whose `router.replace` was deferred because an identical URL
   * was already in flight in `pendingSelfUrls` or equalled `syncedUrl` while
   * other self-navigations were in flight. Flushed once `syncExternal` drains
   * the conflicting entry, or cleared if superseded or settled externally.
   */
  deferredSelfUrl: string | null;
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
      /**
       * True for browser history restores (`popstate` Back/Forward). History
       * restores preempt any in-flight `router.replace` calls and must never
       * be misclassified as a delayed self-echo even when the restored URL
       * matches an entry in `pendingSelfUrls`.
       */
      isRestore?: boolean;
    }
  | { type: "mount" }
  | { type: "unmount" };

export type PokedexUrlTransition = {
  state: PokedexUrlState;
  navigateTo: string | null;
  timer: "schedule" | "cancel" | "none";
};

type SelfNavSchedule = {
  pendingSelfUrls: readonly string[];
  deferredSelfUrl: string | null;
  navigateTo: string | null;
};

function scheduleSelfNavigation(
  state: Pick<PokedexUrlState, "syncedUrl" | "pendingSelfUrls">,
  nextUrl: string,
): SelfNavSchedule {
  const lastExpected =
    state.pendingSelfUrls.length > 0
      ? state.pendingSelfUrls[state.pendingSelfUrls.length - 1]
      : state.syncedUrl;

  if (nextUrl === lastExpected) {
    return {
      pendingSelfUrls: state.pendingSelfUrls,
      deferredSelfUrl: null,
      navigateTo: null,
    };
  }

  if (state.pendingSelfUrls.includes(nextUrl) || nextUrl === state.syncedUrl) {
    return {
      pendingSelfUrls: state.pendingSelfUrls,
      deferredSelfUrl: nextUrl,
      navigateTo: null,
    };
  }

  return {
    pendingSelfUrls: [...state.pendingSelfUrls, nextUrl],
    deferredSelfUrl: null,
    navigateTo: nextUrl,
  };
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
    deferredSelfUrl: null,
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
      state: {
        ...state,
        mounted: false,
        pendingQuery: false,
        pendingSelfUrls: [],
        deferredSelfUrl: null,
      },
      navigateTo: null,
      timer: "cancel",
    };
  }

  if (action.type === "syncExternal") {
    const incomingUrl = buildPokedexUrl(action.filters, action.urlSort ?? action.sort);
    const matchIdx = action.isRestore ? -1 : state.pendingSelfUrls.indexOf(incomingUrl);
    if (matchIdx !== -1) {
      // Stale or current self-navigation echo from an earlier router.replace:
      // consume this entry (and any earlier coalesced entries) without
      // overwriting newer local filter/sort/query state. Because ambiguous
      // repeats are serialised via `deferredSelfUrl`, `pendingSelfUrls` has
      // strictly unique entries so `indexOf` is always unambiguous.
      const remaining = state.pendingSelfUrls.slice(matchIdx + 1);
      const nextStateBase: PokedexUrlState = {
        ...state,
        syncedUrl: incomingUrl,
        pendingSelfUrls: remaining,
        deferredSelfUrl: null,
      };
      if (state.deferredSelfUrl !== null) {
        const flushed = scheduleSelfNavigation(nextStateBase, state.deferredSelfUrl);
        return {
          state: {
            ...nextStateBase,
            pendingSelfUrls: flushed.pendingSelfUrls,
            deferredSelfUrl: flushed.deferredSelfUrl,
          },
          navigateTo: flushed.navigateTo,
          timer: "none",
        };
      }
      return {
        state: nextStateBase,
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
        deferredSelfUrl: null,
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
    const targetUrl = buildPokedexUrl(state.filters, state.sort);
    const scheduled = scheduleSelfNavigation(state, targetUrl);
    return {
      state: {
        ...state,
        pendingQuery: false,
        pendingSelfUrls: scheduled.pendingSelfUrls,
        deferredSelfUrl: scheduled.deferredSelfUrl,
      },
      navigateTo: scheduled.navigateTo,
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

  const targetUrl = buildPokedexUrl(nextFilters, nextSort);
  const scheduled = scheduleSelfNavigation(state, targetUrl);
  return {
    state: {
      ...state,
      filters: nextFilters,
      sort: nextSort,
      pendingQuery: false,
      pendingSelfUrls: scheduled.pendingSelfUrls,
      deferredSelfUrl: scheduled.deferredSelfUrl,
    },
    navigateTo: scheduled.navigateTo,
    timer: "cancel",
  };
}
