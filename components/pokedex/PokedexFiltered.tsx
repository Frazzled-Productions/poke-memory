"use client";

import { useMemo, useState, useCallback, useEffect, useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams, useRouter } from "next/navigation";
import { filterPokemon, parseFilters } from "@/lib/pokemon/filter";
import type { PokemonCellData, PokedexFilters, MasteryStatus } from "@/lib/pokemon/filter";
import { useSuperuser } from "@/lib/superuser/SuperuserContext";
import { sortPokemon, parseSort } from "@/lib/pokedex/sort";
import type { PokedexSortOrder } from "@/lib/pokedex/sort";
import {
  createPokedexUrlState,
  getExternalHistoryRestoreSearch,
  reducePokedexUrlState,
  SEARCH_DEBOUNCE_MS,
  type PokedexUrlAction,
  type PokedexUrlState,
} from "@/lib/pokedex/urlState";
import { useLatestRef } from "@/lib/hooks/useLatestRef";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import { loadLocaleNames } from "@/lib/pokemon/localeNames";
import { DEFAULT_LOCALE } from "@/i18n/locales";
import { KEY_POKEDEX_SORT } from "@/lib/storage/keys";
import PokedexFilterBar from "./PokedexFilterBar";
import PokedexGrid from "./PokedexGrid";
import type { LocaleNameOverride } from "./PokedexGrid";

// ---------------------------------------------------------------------------
// Active filter count
// ---------------------------------------------------------------------------

function countActiveFilters(filters: PokedexFilters): number {
  let count = 0;
  if (filters.query.trim() !== "") count += 1;
  if (filters.types.length > 0) count += 1;
  if (filters.gen !== null) count += 1;
  if (filters.hasAlternateForms) count += 1;
  if (filters.masteryStatus !== "all") count += 1;
  return count;
}

// ---------------------------------------------------------------------------
// Sort persistence helpers
// ---------------------------------------------------------------------------

/**
 * Read the last-used sort order from localStorage so the grid remembers the
 * user's preference across back-navigation. Falls back to "national" when
 * localStorage is unavailable or the stored value is unrecognised.
 */
function readStoredSort(): PokedexSortOrder {
  if (typeof localStorage === "undefined") return "national";
  try {
    const stored = localStorage.getItem(KEY_POKEDEX_SORT);
    if (stored === "alphabetical" || stored === "closest-to-mastery") return stored;
    return "national";
  } catch {
    return "national";
  }
}

/**
 * Persist the chosen sort order to localStorage so it survives navigation.
 */
function writeStoredSort(value: PokedexSortOrder): void {
  try {
    localStorage.setItem(KEY_POKEDEX_SORT, value);
  } catch {
    /* localStorage unavailable - gracefully ignore */
  }
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

type Props = { enrichedPokemon: PokemonCellData[] };

// ---------------------------------------------------------------------------
// PokedexFiltered
// ---------------------------------------------------------------------------

export default function PokedexFiltered({ enrichedPokemon }: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { flags } = useSuperuser();
  const { locale } = usePokemonLocaleContext();
  const t = useTranslations("pokedex");

  const searchParamsKey = searchParams.toString();
  const filters = useMemo(
    () => parseFilters(searchParams),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searchParamsKey],
  );
  // If the URL has a sort param, use it. Otherwise fall back to the localStorage
  // sticky preference so back-navigation restores the last chosen order.
  const sortParam = searchParams.get("sort");
  const urlSort: PokedexSortOrder = useMemo(() => parseSort(sortParam), [sortParam]);
  const sort: PokedexSortOrder = useMemo(
    () => (sortParam ? urlSort : readStoredSort()),
    [sortParam, urlSort],
  );

  // Disclosure state - collapsed by default so the grid is visible first.
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();

  // Local state for query so the input is immediately responsive; URL updates
  // are debounced so we don't push a new history entry on every keystroke.
  const [localQuery, setLocalQuery] = useState(filters.query);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlStateRef = useRef<PokedexUrlState>(
    createPokedexUrlState(filters, sort, urlSort),
  );
  const routerRef = useLatestRef(router);

  const cancelDebounce = useCallback(() => {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const dispatchUrlAction = useCallback(
    (action: PokedexUrlAction) => {
      function apply(nextAction: PokedexUrlAction): void {
        const { state, navigateTo, timer } = reducePokedexUrlState(
          urlStateRef.current,
          nextAction,
        );
        urlStateRef.current = state;
        if (timer === "cancel") {
          cancelDebounce();
        } else if (timer === "schedule") {
          cancelDebounce();
          debounceRef.current = setTimeout(() => {
            debounceRef.current = null;
            apply({ type: "debounceFire" });
          }, SEARCH_DEBOUNCE_MS);
        }
        if (navigateTo !== null) {
          routerRef.current.replace(navigateTo, { scroll: false });
        }
      }
      apply(action);
    },
    [cancelDebounce, routerRef],
  );

  // Cancel any pending debounce on unmount so leaving the Pokédex within 150 ms
  // of typing never pulls the user back via a stale router.replace (#2345).
  useEffect(() => {
    dispatchUrlAction({ type: "mount" });
    return () => {
      dispatchUrlAction({ type: "unmount" });
    };
  }, [dispatchUrlAction]);

  // Keep the URL state machine aligned with external search-param / sort updates.
  // Passing `urlSort` (parsed strictly from `searchParams`, without the
  // localStorage sticky-sort fallback) lets `reducePokedexUrlState` match
  // delayed self-navigation echoes even when localStorage sort changed later.
  useEffect(() => {
    dispatchUrlAction({ type: "syncExternal", filters, sort, urlSort });
  }, [dispatchUrlAction, filters, sort, urlSort]);

  // Browser Back/Forward (`popstate`) and external `history.pushState` /
  // `replaceState` preempt in-flight `router.replace` calls in Next.js's action
  // queue. Dispatching an explicit restore synchronously clears superseded
  // `pendingSelfUrls` before `useSearchParams` re-renders so an external
  // navigation to a URL colliding with an earlier pending write (e.g. Back or
  // `history.pushState(null, "", "/pokedex?gen=1")` during pending
  // `[gen=1, gen=2]`) is never mistaken for a delayed self-echo (#2345).
  useEffect(() => {
    function dispatchExternalRestore(search: string) {
      const params = new URLSearchParams(search);
      const restoredSortParam = params.get("sort");
      const restoredUrlSort = parseSort(restoredSortParam);
      dispatchUrlAction({
        type: "syncExternal",
        filters: parseFilters(params),
        sort: restoredSortParam ? restoredUrlSort : readStoredSort(),
        urlSort: restoredUrlSort,
        isRestore: true,
      });
    }

    function handlePopState() {
      dispatchExternalRestore(window.location.search);
    }

    function wrapHistoryMethod(method: "pushState" | "replaceState"): () => void {
      const prev = window.history[method];
      const wrapped: typeof prev = function (
        this: History,
        data: unknown,
        unused: string,
        url?: string | URL | null,
      ) {
        // Classify BEFORE calling `prev` because Next.js's own history patch
        // mutates non-null `data` in place to attach `__NA: true`.
        const restoreSearch = getExternalHistoryRestoreSearch(
          method,
          data,
          url,
          window.location.href,
        );
        const result = prev.call(this, data, unused, url);
        if (restoreSearch !== null) {
          dispatchExternalRestore(restoreSearch);
        }
        return result;
      };
      window.history[method] = wrapped;
      return () => {
        if (window.history[method] === wrapped) {
          window.history[method] = prev;
        }
      };
    }

    window.addEventListener("popstate", handlePopState);
    const unwrapPush = wrapHistoryMethod("pushState");
    const unwrapReplace = wrapHistoryMethod("replaceState");
    return () => {
      window.removeEventListener("popstate", handlePopState);
      unwrapPush();
      unwrapReplace();
    };
  }, [dispatchUrlAction]);

  // Locale names: loaded once per locale switch. Empty map until loaded.
  const [localeNames, setLocaleNames] = useState<ReadonlyMap<number, LocaleNameOverride>>(
    () => new Map(),
  );

  useEffect(() => {
    if (locale === DEFAULT_LOCALE) {
      setLocaleNames(new Map());
      return;
    }
    // Cancellation guard: if the locale changes while the async fetch is in
    // flight, discard the stale result and do not apply it to state. This
    // mirrors the pattern in lib/i18n/useLocalePokemonName.ts.
    let cancelled = false;
    void loadLocaleNames().then((nameMap) => {
      if (cancelled) return;
      const overrides = new Map<number, LocaleNameOverride>();
      for (const entry of nameMap.values()) {
        const name = entry.nameByLocale[locale];
        if (name) {
          overrides.set(entry.speciesId, { name, lang: locale });
        }
      }
      setLocaleNames(overrides);
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const handleQueryChange = useCallback(
    (q: string) => {
      setLocalQuery(q);
      dispatchUrlAction({ type: "query", query: q });
    },
    [dispatchUrlAction],
  );

  const handleTypeToggle = useCallback(
    (type: string) => {
      dispatchUrlAction({ type: "toggleType", pokemonType: type });
    },
    [dispatchUrlAction],
  );

  const handleGenChange = useCallback(
    (gen: number | null) => {
      dispatchUrlAction({ type: "gen", gen });
    },
    [dispatchUrlAction],
  );

  const handleAlternateFormsToggle = useCallback(() => {
    dispatchUrlAction({ type: "toggleForms" });
  }, [dispatchUrlAction]);

  const handleMasteryChange = useCallback(
    (masteryStatus: MasteryStatus) => {
      dispatchUrlAction({ type: "mastery", masteryStatus });
    },
    [dispatchUrlAction],
  );

  const handleSortChange = useCallback(
    (newSort: PokedexSortOrder) => {
      // Persist to localStorage for sticky behaviour across navigation.
      writeStoredSort(newSort);
      dispatchUrlAction({ type: "sort", sort: newSort });
    },
    [dispatchUrlAction],
  );

  // When pretendAllMastered is on, every Pokémon reads as mastered in the grid,
  // so "new" or "learning" would always yield an empty result. Override the
  // effective mastery filter to "all" so the grid stays coherent.
  const effectiveMasteryStatus: MasteryStatus = flags.pretendAllMastered
    ? "all"
    : filters.masteryStatus;

  const effectiveFilters: PokedexFilters = useMemo(
    () => ({
      ...filters,
      query: localQuery,
      masteryStatus: effectiveMasteryStatus,
    }),
    [filters, localQuery, effectiveMasteryStatus],
  );

  const filtered = useMemo(
    () => filterPokemon(enrichedPokemon, effectiveFilters, locale),
    [enrichedPokemon, effectiveFilters, locale],
  );

  // Apply sort. Memoised on stable `filtered` so toggling filter panel disclosure
  // or unrelated state never re-filters or re-sorts all 1,025 tiles.
  const sorted = useMemo(
    () => sortPokemon(filtered, sort, flags.pretendAllMastered, locale),
    [filtered, sort, flags.pretendAllMastered, locale],
  );

  const activeCount = countActiveFilters(effectiveFilters);

  // When a custom sort is active, collapse into a flat list so the generation
  // headings (which assume national-number order within each section) do not
  // produce misleading groupings. National-number sort preserves the original
  // gen-sectioned layout.
  const isCustomSort = sort !== "national";
  const activeGen = !isCustomSort ? (filters.gen ?? undefined) : undefined;

  return (
    <>
      {/* Filter disclosure - collapsed by default so the grid is the first visible content */}
      <div className="mb-6">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex min-h-[44px] items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
        >
          <svg
            viewBox="0 0 16 16"
            fill="none"
            className="h-4 w-4 text-zinc-500"
            aria-hidden="true"
          >
            <path
              d="M2 4h12M4 8h8M6 12h4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span>{t("filters")}</span>
          {!isOpen && activeCount > 0 && (
            <span
              aria-label={t("activeFilters", { count: activeCount })}
              className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--theme-accent)] px-1.5 text-xs font-semibold text-white"
            >
              {activeCount}
            </span>
          )}
          <svg
            viewBox="0 0 16 16"
            fill="none"
            className={[
              "ml-auto h-4 w-4 text-zinc-400 transition-transform",
              isOpen ? "rotate-180" : "",
            ].join(" ")}
            aria-hidden="true"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {/* Panel is always in the DOM so aria-controls references a real element (#856) */}
        <div id={panelId} hidden={!isOpen}>
          <PokedexFilterBar
            filters={effectiveFilters}
            sort={sort}
            onQueryChange={handleQueryChange}
            onTypeToggle={handleTypeToggle}
            onGenChange={handleGenChange}
            onAlternateFormsToggle={handleAlternateFormsToggle}
            onMasteryChange={handleMasteryChange}
            onSortChange={handleSortChange}
            superuserMasteryLocked={flags.pretendAllMastered}
          />
        </div>
      </div>

      <PokedexGrid
        pokemon={sorted}
        activeGen={activeGen}
        flatList={isCustomSort}
        localeNames={localeNames}
      />
    </>
  );
}
