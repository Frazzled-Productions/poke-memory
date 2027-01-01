"use client";

import CompetitiveCards from "@/components/pokedex/CompetitiveCards";
import { useEffect, useMemo, useState, Suspense } from "react";
import { useTranslations, useFormatter } from "next-intl";
import { mutedText, pageTitle } from "@/lib/utils/class-names";
import { PageShell } from "@/components/ui/PageShell";
import { buildSession, hydrateSession } from "@/lib/review/session";
import type { ReviewableCard } from "@/lib/review/session";
import { loadSession, saveSession, STORAGE_KEY as SESSION_STORAGE_KEY } from "@/lib/review/persistence";
import { useSeed } from "@/lib/pokemon/SeedContext";
import { resolveSeedLoadPhase } from "@/lib/pokemon/seedLoadViewState";
import { SeedLoadError } from "@/components/ui/SeedLoadError";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import { derivePokedexGridProgress } from "@/lib/pokedex/speciesProgress";
import { useLocalStorageKey } from "@/lib/hooks/useLocalStorageKey";
import { LoadingSkeleton } from "@/components/pokedex/PokedexGrid";
import PokedexFiltered from "@/components/pokedex/PokedexFiltered";

export default function PokedexPage() {
  const t = useTranslations("pokedex");
  const format = useFormatter();
  const { locale } = usePokemonLocaleContext();
  const { seed, error: seedError, retry: seedRetry } = useSeed();
  const [cards, setCards] = useState<ReviewableCard[] | null>(null);
  const storageVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  const phase = resolveSeedLoadPhase({
    seed,
    error: seedError,
    dataReady: cards !== null,
  });

  useEffect(() => {
    if (seed === null) return;
    const currentSeed = seed; // capture non-null reference for async closure
    let cancelled = false;
    async function load() {
      const saved = await loadSession();
      if (cancelled) return;
      if (saved !== null) {
        const { cards: hydrated, anyHealed } = hydrateSession(
          saved.cards,
          currentSeed.seedPokemon,
          [],
          new Date(),
          { locale },
        );
        // Persist healed cards so the fixed point is durable across all entry
        // points, not only Practice (#1506).
        if (anyHealed) {
          await saveSession({ cards: hydrated, limits: saved.limits });
        }
        if (!cancelled) setCards(hydrated);
      } else {
        setCards(buildSession(currentSeed.seedPokemon, [], undefined, { locale }));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [storageVersion, seed, locale]);

  // Default forms only - one tile per species. Memoised so unrelated re-renders
  // do not rebuild all 1,025 PokemonCellData objects and defeat downstream memoisation.
  const defaultFormPokemon = useMemo(
    () =>
      (seed?.seedPokemon ?? []).filter(
        (p) => p.isDefaultForm === undefined || p.isDefaultForm,
      ),
    [seed],
  );

  const { introduced, enrichedPokemon } = useMemo(
    () => derivePokedexGridProgress(cards, defaultFormPokemon, locale),
    [cards, defaultFormPokemon, locale],
  );

  return (
    <PageShell width="wide">
        <h1 className={`mb-2 ${pageTitle}`}>
          {t("title")}
        </h1>
        {phase === "error" ? (
          <div className="mt-8">
            <SeedLoadError onRetry={seedRetry} />
          </div>
        ) : (
          <>
            <p className={`mb-8 ${mutedText} tabular-nums`}>
              {phase === "loading" ? (
                <span className="inline-block h-4 w-36 max-w-full animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
              ) : (
                t("introduced", {
                  introduced: format.number(introduced),
                  total: format.number(defaultFormPokemon.length),
                })
              )}
            </p>

            {phase === "loading" ? (
              <LoadingSkeleton />
            ) : (
              <Suspense fallback={<LoadingSkeleton />}>
                <CompetitiveCards pokemon={defaultFormPokemon} />
                <PokedexFiltered enrichedPokemon={enrichedPokemon} />
              </Suspense>
            )}
          </>
        )}
    </PageShell>
  );
}
