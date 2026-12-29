"use client";
// lib/i18n/useLocalePokemonName.ts
// Hook for resolving a Pokémon's locale-appropriate display name (#1260).
//
// Reads the sidecar cache during render, so a warm cache gives the locale name
// on the first frame. A cold cache shows English until the sidecar loads. Falls back to the English name if the sidecar is unavailable.
//
// The Pokémon-name locale is independent of the app UI locale (#1260 follow-up).
// It is read from `UserSettings.pokemonNameLocale` (localStorage) via
// `PokemonLocaleContext` rather than calling `loadSettings()` directly. This
// means all N call sites on a page share one subscription instead of N - the
// structural fix for the hydration timeout on WebKit CI (#1329).

import { useEffect, useMemo, useReducer } from "react";
import { loadLocaleNames, getLocaleName, getTransliteration } from "@/lib/pokemon/localeNames";
import { DEFAULT_LOCALE } from "@/i18n/locales";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import type { TransliterationLocale } from "@/lib/pokemon/seed";

export type LocalePokemonName = {
  /** The primary display name in the active locale. */
  name: string;
  /**
   * Transliteration in Latin script, or null when not applicable (en locale or
   * not yet loaded).
   */
  transliteration: string | null;
};

/**
 * Resolves the locale-appropriate display name for a Pokémon species.
 *
 * The locale is read from `PokemonLocaleContext`, which consolidates the
 * `pokemonNameLocale` setting subscription into a single provider for the
 * whole tree.  Each call site costs one `useContext` read per render rather
 * than one `loadSettings()` call + two event-listener registrations.
 *
 * The hook's external API is unchanged - existing call sites continue to work
 * without modification.
 *
 * @param speciesId  PokéAPI species ID (matches SeedPokemon.speciesId).
 * @param englishName  The English name - used immediately and as a fallback.
 *
 * With a warm sidecar cache the first render is already localised; otherwise it
 * is the English name, updated once the sidecar resolves.
 */
export function useLocalePokemonName(
  speciesId: number | undefined,
  englishName: string,
): LocalePokemonName {
  // O(1) context read - the subscription is owned by PokemonLocaleProvider.
  const { locale } = usePokemonLocaleContext();

  // Derived during render (not held in state) so a warm cache never flashes
  // English, and a reused card never flashes the previous species' name.
  const needsLookup = Boolean(speciesId) && locale !== DEFAULT_LOCALE;
  const found = needsLookup ? getLocaleName(speciesId as number, locale) : undefined;
  const transliteration =
    found !== undefined
      ? (getTransliteration(speciesId as number, locale as TransliterationLocale) ?? null)
      : null;
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!needsLookup || found !== undefined) return;
    let cancelled = false;
    void loadLocaleNames().then(() => {
      if (!cancelled) rerender();
    });
    return () => {
      cancelled = true;
    };
  }, [needsLookup, found, speciesId, locale]);

  const name = found ?? englishName;
  return useMemo(() => ({ name, transliteration }), [name, transliteration]);
}
