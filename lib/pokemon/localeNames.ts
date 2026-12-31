// lib/pokemon/localeNames.ts
// Lazy-loaded sidecar for multi-locale Pokemon names (#1259).
//
// `generated-locale-names.json` is served from `public/pokemon-data/` and
// never bundled into the critical JS path.  The data is gated in the UI by
// the `languages` Labs flag (#1260); this module provides the data layer.
//
// The payload shape is an array of PokemonLocaleNames entries, indexed on
// load into a Map<speciesId, PokemonLocaleNames> for O(1) lookup.

import type { PokemonNameLocale, PokemonLocaleNames } from "@/lib/pokemon/seed";
import { createAsyncCache } from "@/lib/pokemon/asyncCache";

// ---------------------------------------------------------------------------
// Module-level cache (singleton per JS context)
// ---------------------------------------------------------------------------

const localeNamesCache = createAsyncCache<Map<number, PokemonLocaleNames>>(
  async () => {
    const res = await fetch("/pokemon-data/generated-locale-names.json");
    if (!res.ok) throw new Error(`Locale-names fetch failed: ${res.status}`);
    const entries = (await res.json()) as PokemonLocaleNames[];
    return new Map<number, PokemonLocaleNames>(
      entries.map((e) => [e.speciesId, e]),
    );
  },
  // Non-fatal: callers fall back to English for this attempt without caching
  // the empty map so a later call can retry and recover (#2350).
  { onError: () => new Map() },
);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Fetch and cache the locale-names sidecar.  Safe to call concurrently -
 * only one network request is ever in flight.
 */
export function loadLocaleNames(): Promise<Map<number, PokemonLocaleNames>> {
  return localeNamesCache.load();
}

/**
 * Return the locale name for a species, or `undefined` if the sidecar has
 * not been loaded yet or does not contain an entry for this species.
 *
 * Callers should `await loadLocaleNames()` before calling this for a
 * guaranteed result.  In a synchronous context (e.g. render), this returns
 * `undefined` on the first render and the correct value after rehydration.
 */
export function getLocaleName(
  speciesId: number,
  locale: PokemonNameLocale,
): string | undefined {
  return localeNamesCache.getIfLoaded()?.get(speciesId)?.nameByLocale[locale];
}

/**
 * Return the transliteration for a species and locale, or `undefined` if
 * not yet loaded or not available.
 *
 * `locale` must be `"ja"`, `"zh-Hans"`, or `"zh-Hant"` - English has no
 * transliteration.
 */
export function getTransliteration(
  speciesId: number,
  locale: "ja" | "zh-Hans" | "zh-Hant",
): string | undefined {
  return localeNamesCache.getIfLoaded()?.get(speciesId)?.transliterationByLocale[locale];
}

/**
 * Synchronous snapshot of the currently-loaded locale names, keyed by
 * speciesId.  Returns an empty Map before `loadLocaleNames()` resolves.
 */
export function getLocaleNamesSnapshot(): ReadonlyMap<number, PokemonLocaleNames> {
  return localeNamesCache.getIfLoaded() ?? new Map();
}

// ---------------------------------------------------------------------------
// Test helpers (reset module-level state between tests)
// ---------------------------------------------------------------------------

/** @internal - test use only.  Resets the in-memory cache. */
export function _resetLocaleNamesCache(): void {
  localeNamesCache.reset();
}
