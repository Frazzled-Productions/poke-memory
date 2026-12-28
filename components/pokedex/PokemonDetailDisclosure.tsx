"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCardClass } from "@/lib/review/useCardClass";
import { getTypeName } from "@/lib/i18n/typeNames";
import { useNextReviewDate } from "@/lib/review/useNextReviewDate";
import { colStack, mutedText, mutedTextXs, sectionLabelSmSubtle } from "@/lib/utils/class-names";
import type { SeedPokemon, EvolutionNode } from "@/lib/pokemon/seed";
import { getSeedIfLoaded } from "@/lib/pokemon/seed-async";
import { getPokemonFacts, isFlavorTextsReady, loadFlavorTexts } from "@/lib/pokemon/facts";
import { TYPE_COLORS } from "@/lib/pokemon/types";
import type { CardClassOrPending } from "@/lib/review/useCardClass";
import { useSuperuser } from "@/lib/superuser/SuperuserContext";
import { useLocalePokemonName } from "@/lib/i18n/useLocalePokemonName";
import { NameTtsButton } from "@/components/pokedex/NameTtsButton";
import { CryButton } from "@/components/pokedex/CryButton";
import { LOCKED_SILHOUETTE_CLASS } from "@/components/pokedex/silhouette";
import { FavouriteControls } from "@/components/favourite/FavouriteControls";
import { SpritePreloader } from "@/components/sprites/SpritePreloader";
import {
  POKEDEX_DETAIL_SPRITE_SIZE,
  POKEDEX_FORM_SPRITE_SIZE,
  POKEDEX_NODE_SPRITE_SIZE,
} from "@/lib/sprites/sizes";
import { loadSession } from "@/lib/review/persistence";
import { computeSpeciesLegStatuses } from "@/lib/stats/legStatus";
import type { SpeciesLegStatus } from "@/lib/stats/legStatus";
import { LegStatusText } from "@/components/ui/LegStatusText";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import { loadSettings } from "@/lib/settings/persistence";
import { formatDate, formatMonthYear, detectDateFormat, detectTimezone, type DateFormat } from "@/lib/utils/format-date";
import { useSpeciesMasteryDate } from "@/lib/timeline/useSpeciesMasteryDate";

function zeroPad(id: number): string {
  return String(id).padStart(3, "0");
}

// ---------------------------------------------------------------------------
// Per-leg status hook + sub-component (#1766)
// ---------------------------------------------------------------------------

/** Combined result of the single `loadSession()` read shared by both the
 * per-leg status section and the #1948 journey line. */
type SpeciesJourney = {
  legStatus: SpeciesLegStatus | null;
  firstSeen: string | null;
};

const EMPTY_JOURNEY: SpeciesJourney = { legStatus: null, firstSeen: null };

/**
 * Loads the session ONCE and derives both the per-leg status (#1766) and the
 * first-reviewed date (#1948) for one species from the same `session.cards`
 * snapshot - two independent `loadSession()` calls per detail-page open
 * (one IDB read each) were merged into this single hook per review feedback
 * on #1954.
 *
 * `legStatus`: null while loading or when the species has no cards.
 * Suppressed when pretendAllMastered is on (caller must check).
 *
 * `firstSeen`: "For name cards, the card id IS the species id" (see
 * `computeSpeciesLegStatuses`) - so this filters on `card.id === speciesId`.
 * Deliberately LOCALE-INDEPENDENT (#1954 correctness fix): "first reviewed"
 * is a journey milestone, not a per-locale mastery fact, so this takes the
 * EARLIEST non-null `firstSeen` across ALL of the species' name cards
 * regardless of `locale` - a species practised only in English still shows
 * its first-reviewed date after the display language switches to Japanese.
 * (Contrast with `legStatus`, which stays correctly per-locale.) Also
 * deliberately gated on `firstSeen !== null` directly by the caller, NOT on
 * card class - `firstSeen` is set on the first grade even during a learning
 * step when `lastReview` is still null, so a just-started species should show
 * its first-reviewed date immediately. null while loading, when the species
 * has no cards, or when no name card has ever been graded.
 */
function useSpeciesJourney(speciesId: number, locale: string): SpeciesJourney {
  const [journey, setJourney] = useState<SpeciesJourney>(EMPTY_JOURNEY);

  useEffect(() => {
    let cancelled = false;
    void loadSession().then((session) => {
      if (cancelled || session === null) return;

      // Cast locale: the helper accepts AppLocale; if an unsupported string
      // is passed it degrades gracefully (no matching cards, null return).
      const map = computeSpeciesLegStatuses(
        session.cards,
        locale as Parameters<typeof computeSpeciesLegStatuses>[1],
        false,
      );
      const legStatus = map.get(speciesId) ?? null;

      // Locale-independent by design (#1954): earliest firstSeen across ALL
      // of the species' name cards, not just the one matching the current
      // display locale.
      const firstSeenDates = session.cards
        .filter((c) => c.cardType === "name" && c.id === speciesId)
        .map((c) => c.state.firstSeen)
        .filter((d): d is string => d !== null);
      const firstSeen =
        firstSeenDates.length === 0
          ? null
          : firstSeenDates.reduce((min, d) => (d < min ? d : min), firstSeenDates[0]);

      setJourney({ legStatus, firstSeen });
    });
    return () => {
      cancelled = true;
    };
  }, [speciesId, locale]);

  return journey;
}

/**
 * A single direction row in the per-leg status section.
 * WCAG 1.4.1: colour paired with a text token, not colour-only.
 */
function LegStatusRow({
  label,
  legStatus,
}: {
  label: string;
  legStatus: import("@/lib/stats/legStatus").LegStatus;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5">
      <span className={mutedTextXs}>{label}</span>
      <LegStatusText status={legStatus} className="text-xs font-medium" />
    </div>
  );
}

const STAT_ORDER = ["hp", "attack", "defense", "specialAttack", "specialDefense", "speed"] as const;
type StatKey = (typeof STAT_ORDER)[number];

const STAT_KEY_MAP: Record<StatKey, string> = {
  hp: "statHp",
  attack: "statAttack",
  defense: "statDefense",
  specialAttack: "statSpAtk",
  specialDefense: "statSpDef",
  speed: "statSpeed",
};

function statBarColor(value: number): string {
  if (value >= 100) return "bg-green-500";
  if (value >= 50)  return "bg-amber-400";
  return "bg-red-500";
}

// Lazily-built sprite lookup - memoised once the seed has loaded.
let _spriteCacheByIdCache: Record<number, string> | null = null;

function getSpriteById(): Record<number, string> {
  if (_spriteCacheByIdCache !== null) return _spriteCacheByIdCache;
  const seed = getSeedIfLoaded();
  if (!seed) return {};
  _spriteCacheByIdCache = Object.fromEntries(seed.seedPokemon.map((p) => [p.id, p.spriteUrl]));
  return _spriteCacheByIdCache;
}

function EvolutionChainNode({ node }: { node: EvolutionNode }) {
  const t = useTranslations("pokedex");
  const { flags } = useSuperuser();
  const nodeSprite = getSpriteById()[node.speciesId];
  const rawNodeClass: CardClassOrPending = useCardClass(node.speciesId);
  const nodeClass: CardClassOrPending =
    flags.pretendAllMastered && rawNodeClass !== "pending" ? "mastered" : rawNodeClass;
  const nodePending = nodeClass === "pending";
  const nodeLocked = nodeClass === "locked";
  const nodeLearning = nodeClass === "learning";
  const { locale } = usePokemonLocaleContext();
  const { name: nodeName } = useLocalePokemonName(node.speciesId, node.name);
  const nodeNameLang = nodeName !== node.name ? locale : undefined;

  if (nodePending) {
    return (
      <div className="flex flex-col items-center gap-0.5 rounded-lg p-1.5 animate-pulse">
        <div className="h-10 w-10 rounded bg-zinc-200 dark:bg-zinc-700" />
        <div className="h-3 w-10 rounded bg-zinc-200 dark:bg-zinc-700" />
      </div>
    );
  }

  return (
    <Link
      href={"/pokedex/" + node.speciesId}
      aria-label={nodeLocked ? t("lockedAriaLabel", { number: zeroPad(node.speciesId) }) : nodeName}
      className="flex flex-col items-center gap-0.5 rounded-lg p-1.5 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2"
    >
      {nodeSprite ? (
        <Image
          src={nodeSprite}
          alt={nodeLocked ? t("lockedAriaLabel", { number: zeroPad(node.speciesId) }) : nodeName}
          width={POKEDEX_NODE_SPRITE_SIZE}
          height={POKEDEX_NODE_SPRITE_SIZE}
          className={[
            "h-10 w-10 object-contain",
            nodeLocked ? LOCKED_SILHOUETTE_CLASS : nodeLearning ? "grayscale opacity-60" : "",
          ].join(" ")}
        />
      ) : (
        <div
          className="h-10 w-10 rounded-full bg-zinc-200 dark:bg-zinc-700"
          aria-hidden="true"
        />
      )}
      <span
        lang={nodeLocked ? undefined : nodeNameLang}
        className="text-xs text-center text-zinc-600 dark:text-zinc-300 leading-tight max-w-[4rem]"
      >
        {nodeLocked ? "???" : nodeName}
      </span>
    </Link>
  );
}

function buildStages(chain: EvolutionNode[]): EvolutionNode[][] {
  if (chain.length === 0) return [];
  const stages: EvolutionNode[][] = [];
  let remaining = [...chain];
  const stage1 = remaining.filter((n) => n.evolvesFromId === null);
  if (stage1.length === 0) return [];
  stages.push(stage1);
  remaining = remaining.filter((n) => n.evolvesFromId !== null);
  while (remaining.length > 0) {
    const parentIds = new Set(stages[stages.length - 1].map((n) => n.speciesId));
    const next = remaining.filter((n) => parentIds.has(n.evolvesFromId!));
    if (next.length === 0) break;
    stages.push(next);
    const nextIds = new Set(next.map((n) => n.speciesId));
    remaining = remaining.filter((n) => !nextIds.has(n.speciesId));
  }
  return stages;
}

// ---------------------------------------------------------------------------
// FormBlock - collapsible block for a single alternate form
// ---------------------------------------------------------------------------

function FormBlock({ form }: { form: SeedPokemon }) {
  const tPokedex = useTranslations("pokedex");
  const tTypes = useTranslations("types");
  // Resolve locale-aware name so alternate-form headings honour the active
  // pokemonNameLocale setting (#1327).
  // eslint-disable-next-line no-restricted-syntax -- displayName is the English-fallback arg to useLocalePokemonName, not a direct render
  const { name: formLocaleName } = useLocalePokemonName(form.speciesId, form.displayName);
  return (
    <details className="group rounded-lg border border-zinc-200 dark:border-zinc-800">
      <summary className="flex cursor-pointer select-none list-none items-center gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 rounded-lg">
        {/* Sprite thumbnail */}
        <Image
          src={`/sprites/pokemon/${form.id}.png`}
          alt={formLocaleName}
          width={POKEDEX_NODE_SPRITE_SIZE}
          height={POKEDEX_NODE_SPRITE_SIZE}
          className="h-10 w-10 object-contain"
        />
        <span className="flex-1 text-sm font-medium text-foreground">
          {formLocaleName}
        </span>
        {/* Chevron */}
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="h-4 w-4 text-zinc-400 transition-transform group-open:rotate-180"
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
      </summary>

      <div className="border-t border-zinc-200 px-4 pb-4 pt-3 dark:border-zinc-800">
        {/* Full sprite */}
        <div className="mb-3 flex justify-center">
          <Image
            src={`/sprites/pokemon/${form.id}.png`}
            alt={formLocaleName}
            width={POKEDEX_FORM_SPRITE_SIZE}
            height={POKEDEX_FORM_SPRITE_SIZE}
            className="h-28 w-28 object-contain"
          />
        </div>

        {/* Types */}
        <div className="mb-3 flex justify-center gap-2" aria-label={tPokedex("typesAriaLabel")}>
          {form.types.map((type) => {
            const colors = TYPE_COLORS[type] ?? { bg: "bg-zinc-400", text: "text-white" };
            return (
              <span
                key={type}
                className={[
                  "rounded-full px-3 py-0.5 text-xs font-semibold",
                  colors.bg,
                  colors.text,
                ].join(" ")}
              >
                {getTypeName(type, tTypes)}
              </span>
            );
          })}
        </div>

        {/* Audio buttons */}
        <div className="flex justify-center gap-2">
          <NameTtsButton name={formLocaleName} id={form.id} />
          <CryButton cryUrl={form.cryUrl} label={formLocaleName} />
        </div>
      </div>
    </details>
  );
}

export function PokemonDetailDisclosure({
  pokemon,
  forms = [],
}: {
  pokemon: SeedPokemon;
  forms?: SeedPokemon[];
}) {
  const t = useTranslations("pokedex");
  const tTypes = useTranslations("types");
  const tLeg = useTranslations("stats.legStatus");
  const { flags } = useSuperuser();
  const { locale: pokemonLocale } = usePokemonLocaleContext();
  const { id, spriteUrl, types, stats, flavorText, evolutionChain } = pokemon;
  const rawCardClass = useCardClass(id);
  const cardClass =
    flags.pretendAllMastered && rawCardClass !== "pending" ? "mastered" : rawCardClass;
  const isPending = cardClass === "pending";
  const isLocked = cardClass === "locked";
  const isMasteredCard = cardClass === "mastered";
  const isLearning = cardClass === "learning";
  // Always called (hooks must not be conditional). Only rendered when
  // pretendAllMastered is off - the flag fakes mastery state without altering
  // the SRS schedule, so showing schedule info alongside faked-mastery UI
  // would be misleading.
  const nextReview = useNextReviewDate(id);
  // Per-leg status (#1766) + first-reviewed date (#1948) for this species,
  // derived from a single shared `loadSession()` read (see hook doc - #1954
  // review feedback merged what were two independent IDB reads). Always
  // called (hooks must not be conditional). `legStatus` is suppressed in
  // render when pretendAllMastered is on or the species is locked/pending;
  // `firstSeen` is a real timestamp never fabricated under pretendAllMastered.
  const { legStatus, firstSeen } = useSpeciesJourney(pokemon.speciesId, pokemonLocale);
  // Approximate mastery-crossing date (#1956, rescoped: derive, don't
  // store), from a single FSRS replay of the grade log shared across every
  // detail-page mount (see lib/timeline/useSpeciesMasteryDate.ts). Always
  // called (hooks must not be conditional). Returns null while loading, when
  // no crossing is recoverable, or when pretendAllMastered is on - the
  // caller must degrade to the existing date-less badge in every case.
  const masteryDate = useSpeciesMasteryDate(
    pokemon.speciesId,
    pokemonLocale,
    flags.pretendAllMastered,
  );
  // Regional prefs for date rendering, resolved the same way as
  // useNextReviewDate.ts / app/stats/page.tsx: stored setting first, browser
  // detection as the fallback. Lazy `useState` initializer keeps this a
  // one-off synchronous read (no flicker from an async effect).
  const [dateFormat] = useState<DateFormat>(() => loadSettings().dateFormat ?? detectDateFormat());
  const [timezone] = useState<string>(() => loadSettings().timezone ?? detectTimezone());
  // Resolve locale-aware name for audio buttons on the main species heading.
  // Falls back to `name` synchronously until the locale sidecar loads (#1327).
  // eslint-disable-next-line no-restricted-syntax -- displayName is the English-fallback arg to useLocalePokemonName, not a direct render
  const englishName = pokemon.displayName;
  const { name: pokemonLocaleName, transliteration } = useLocalePokemonName(pokemon.speciesId, englishName);
  // lang only when the name really is in that language: it stays English until
  // the sidecar loads, or if the sidecar is unavailable.
  const nameLang = pokemonLocaleName !== englishName ? pokemonLocale : undefined;

  // Kick off flavour-text fetch the first time any disclosure opens. The cache
  // is shared across all instances so concurrent disclosures only fetch once.
  // `flavorLoaded` is stored in state so the component re-renders once the async
  // load resolves - without this, game labels never appear on a cold first visit
  // because `getPokemonFacts` reads the module-level cache synchronously at render
  // time and the mastery re-render races the network fetch (#1559).
  const [flavorLoaded, setFlavorLoaded] = useState(isFlavorTextsReady);
  useEffect(() => {
    if (flavorLoaded) return;
    let cancelled = false;
    void loadFlavorTexts().then(() => {
      if (!cancelled) setFlavorLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [flavorLoaded]);

  const facts = getPokemonFacts(pokemon);
  const stages = buildStages(evolutionChain);
  const showEvolution = stages.length > 1;

  // Client-side document.title update (#1734 / #1729).
  // When the species is unlocked/learned, update the browser tab to show the
  // localised species name (e.g. "Pikachu - Pokédex - Poké Memory") so the
  // user's own tab is informative. Locked species keep the server-rendered
  // number-only title so names never appear in share/search contexts.
  useEffect(() => {
    if (!isLocked && !isPending && pokemonLocaleName) {
      document.title = `${pokemonLocaleName} - Pokédex - Poké Memory`;
    }
    // Restore the server-rendered title on unmount so navigating back to the
    // Pokédex list doesn't retain a stale species name.
    return () => {
      document.title = `Pokémon #${zeroPad(id)} - Pokédex - Poké Memory`;
    };
  }, [isLocked, isPending, pokemonLocaleName, id]);

  if (isPending) {
    return (
      <div className="flex flex-col items-center gap-4 animate-pulse">
        <div className="h-4 w-12 rounded bg-zinc-200 dark:bg-zinc-700" />
        <div className="h-48 w-48 rounded-lg bg-zinc-200 dark:bg-zinc-700" />
        <div className="h-8 w-32 rounded bg-zinc-200 dark:bg-zinc-700" />
      </div>
    );
  }

  // Collect evo-chain sprite URLs (excluding the current Pokémon, which is
  // already the main visible image) and warm them in the background so nodes
  // render without pop-in when the chain section scrolls into view.
  // Only preload when the Evolution Chain section will actually render - if
  // the card is not mastered or there are no multi-stage siblings, the section
  // is hidden and pre-fetching those sprites would waste bytes.
  const evoNodeUrls =
    isMasteredCard && showEvolution
      ? evolutionChain
          .filter((node) => node.speciesId !== id)
          .map((node) => getSpriteById()[node.speciesId])
          .filter((url): url is string => Boolean(url))
      : [];

  return (
    <>
      {evoNodeUrls.length > 0 && (
        <SpritePreloader
          sizedUrls={evoNodeUrls.map((src) => ({
            src,
            width: POKEDEX_NODE_SPRITE_SIZE,
          }))}
        />
      )}
      <div className="flex flex-col items-center gap-4">
        <p className="text-sm font-mono text-zinc-400 dark:text-zinc-500">
          #{zeroPad(id)}
        </p>
        <Image
          src={spriteUrl}
          alt={isLocked ? t("lockedAriaLabel", { number: zeroPad(id) }) : pokemonLocaleName}
          width={POKEDEX_DETAIL_SPRITE_SIZE}
          height={POKEDEX_DETAIL_SPRITE_SIZE}
          preload
          className={[
            "h-48 w-48 object-contain",
            isLocked ? LOCKED_SILHOUETTE_CLASS : isLearning ? "grayscale opacity-60" : "",
          ].join(" ")}
        />
        {isLocked ? (
          /*
           * Locked h1: display the national-dex number (e.g. "#025") in muted
           * styling so there is a meaningful visible label (#1734 / #1729).
           * The aria-label ("Pokémon #025") prevents digit-by-digit
           * screen-reader reading of the pound sign + digits.
           *
           * Owner decision: show #{zeroPad(id)} visually - NOT "???" - so both
           * sighted and AT users see a purposeful label rather than three
           * question marks.
           */
          <h1
            className="text-3xl font-bold tracking-tight text-zinc-300 dark:text-zinc-700"
            aria-label={t("lockedAriaLabel", { number: zeroPad(id) })}
          >
            #{zeroPad(id)}
          </h1>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="flex flex-col items-center">
              <h1 lang={nameLang} className="text-3xl font-bold tracking-tight text-foreground">
                {pokemonLocaleName}
              </h1>
              {/* Transliteration aid (rōmaji / pinyin) under a CJK name. */}
              {transliteration !== null && (
                <p lang={pokemonLocale === "ja" ? "ja-Latn" : "zh-Latn"} className={mutedText}>
                  {transliteration}
                </p>
              )}
            </div>
            <NameTtsButton name={pokemonLocaleName} id={pokemon.id} />
            <CryButton cryUrl={pokemon.cryUrl} label={pokemonLocaleName} />
          </div>
        )}
        {!isLocked && (
          <div className="flex gap-2" aria-label={t("typesAriaLabel")}>
            {types.map((type) => {
              const colors = TYPE_COLORS[type] ?? { bg: "bg-zinc-400", text: "text-white" };
              return (
                <span
                  key={type}
                  className={[
                    "rounded-full px-3 py-0.5 text-xs font-semibold",
                    colors.bg,
                    colors.text,
                  ].join(" ")}
                >
                  {getTypeName(type, tTypes)}
                </span>
              );
            })}
          </div>
        )}
        {/* Favourite and heart toggles (#2187): on every detail page,
            silhouettes included. A locked page labels them by number so the
            name stays hidden. */}
        <FavouriteControls
          speciesId={pokemon.speciesId}
          name={isLocked ? t("lockedAriaLabel", { number: zeroPad(id) }) : pokemonLocaleName}
        />
      </div>

      {!isLocked &&
        !flags.pretendAllMastered &&
        nextReview.status !== "pending" &&
        nextReview.status !== "not-started" && (
          <p className={`mt-2 ${mutedTextXs}`}>
            {nextReview.status === "due-today"
              ? t("dueToday")
              : t("nextReviewInDays", { count: nextReview.days })}
          </p>
        )}

      {/* Journey line (#1948): first-reviewed date + a "Mastered" badge, plus
          an approximate mastery date (#1956, rescoped: derive, don't store).
          "First reviewed" is gated on the real `firstSeen` timestamp
          directly (not on card class) so a species mid-way through its
          first learning step still shows the date. The Mastered badge
          reflects CURRENT mastery (same source as the tile colour) - it
          correctly disappears again if the species lapses. The mastery date
          only ANNOTATES an already-true badge (never gates it): it's derived
          from a best-effort FSRS replay of the grade log, so it degrades to
          the plain date-less badge whenever no crossing is recoverable
          (never mastered in the log, guest's 365-day window exceeded, or
          pretendAllMastered fakes mastery without a real crossing). The date
          text is a SEPARATE element from "Mastered" so the badge's
          accessible name/exact-text match is unaffected. */}
      {!isLocked && !isPending && (firstSeen !== null || isMasteredCard) && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          {firstSeen !== null && (
            <span className={mutedTextXs}>
              {t("firstReviewed", { date: formatDate(firstSeen, dateFormat, timezone) })}
            </span>
          )}
          {isMasteredCard && (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
              {t("mastered")}
            </span>
          )}
          {isMasteredCard && masteryDate !== null && (
            <span className={mutedTextXs}>
              {t("masteredAround", { date: formatMonthYear(masteryDate, dateFormat) })}
            </span>
          )}
        </div>
      )}

      {/* Per-direction leg status (#1766). Shown only when the species is
          learning/mastered and pretendAllMastered is off - faked mastery
          state would give a misleading picture. Suppressed while loading
          (legStatus null) to avoid flicker. */}
      {!isLocked && !isPending && !flags.pretendAllMastered && legStatus !== null && (
        <div
          className="mt-3 flex flex-col gap-0.5 rounded-lg border border-zinc-100 px-3 py-2 dark:border-zinc-800"
          aria-label={tLeg("nameDirection") + " / " + tLeg("reverseDirection")}
        >
          <LegStatusRow label={tLeg("nameDirection")} legStatus={legStatus.name} />
          <LegStatusRow label={tLeg("reverseDirection")} legStatus={legStatus.reverse} />
          {legStatus.isBlocked && (
            <p className={`mt-1 text-xs ${mutedTextXs}`}>
              {legStatus.blockingLeg === "name"
                ? tLeg("blockedOnName")
                : tLeg("blockedOnReverse")}
            </p>
          )}
        </div>
      )}

      {isLocked ? (
        <p className="mt-8 text-sm text-zinc-400 dark:text-zinc-500 text-center">
          {t("lockedHint")}
        </p>
      ) : (
        <p className="mt-8 text-sm italic text-zinc-500 dark:text-zinc-400 leading-relaxed">
          {flavorText}
        </p>
      )}

      {isMasteredCard ? (
        <section aria-labelledby="stats-heading" className="mt-8">
          <h2
            id="stats-heading"
            className={`mb-3 ${sectionLabelSmSubtle}`}
          >
            {t("baseStatsHeading")}
          </h2>
          <dl className={colStack}>
            {STAT_ORDER.map((key: StatKey) => {
              const value = stats[key];
              const pct = Math.min((value / 255) * 100, 100);
              return (
                <div
                  key={key}
                  className="grid grid-cols-[6rem_1fr_2.5rem] items-center gap-3"
                >
                  <dt className="text-xs font-medium text-zinc-500 dark:text-zinc-400 text-right">
                    {t(STAT_KEY_MAP[key] as Parameters<typeof t>[0])}
                  </dt>
                  <dd className="relative h-2.5 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                    <div
                      className={["absolute inset-y-0 left-0 rounded-full", statBarColor(value)].join(" ")}
                      style={{ width: pct + "%" }}
                      role="presentation"
                    />
                  </dd>
                  <span className="text-xs font-mono text-right text-zinc-600 dark:text-zinc-300">
                    {value}
                  </span>
                </div>
              );
            })}
          </dl>
        </section>
      ) : !isLocked ? null : (
        <section aria-labelledby="stats-heading-locked" className="mt-8">
          <h2
            id="stats-heading-locked"
            className={`mb-3 ${sectionLabelSmSubtle}`}
          >
            {t("baseStatsHeading")}
          </h2>
          <p className="text-sm text-zinc-400 dark:text-zinc-500">
            {t("lockedSectionHint")}
          </p>
        </section>
      )}

      {isMasteredCard ? (
        <section aria-labelledby="facts-heading" className="mt-10">
          <h2
            id="facts-heading"
            className={`mb-3 ${sectionLabelSmSubtle}`}
          >
            {t("factsHeading")}
          </h2>
          <dl className={colStack}>
            {facts.map((fact, i) => (
              <div key={i} className="flex gap-3 text-sm">
                <dt className="w-32 shrink-0 text-right text-xs font-medium text-zinc-500 dark:text-zinc-400 pt-0.5">
                  {fact.label}
                </dt>
                <dd className="text-zinc-700 dark:text-zinc-200">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : !isLocked ? null : (
        <section aria-labelledby="facts-heading-locked" className="mt-10">
          <h2
            id="facts-heading-locked"
            className={`mb-3 ${sectionLabelSmSubtle}`}
          >
            {t("factsHeading")}
          </h2>
          <p className="text-sm text-zinc-400 dark:text-zinc-500">
            {t("lockedSectionHint")}
          </p>
        </section>
      )}

      {isMasteredCard && showEvolution ? (
        <section aria-labelledby="evo-heading" className="mt-10">
          <h2
            id="evo-heading"
            className={`mb-4 ${sectionLabelSmSubtle}`}
          >
            {t("evolutionChainHeading")}
          </h2>
          <div className="flex flex-wrap items-start justify-center gap-2 sm:flex-nowrap">
            {stages.map((stage, stageIndex) => (
              <div key={stageIndex} className="flex items-center gap-2">
                {stageIndex > 0 && (
                  <span
                    className="text-zinc-400 dark:text-zinc-500 text-xl select-none"
                    aria-hidden="true"
                  >
                    &#8594;
                  </span>
                )}
                <div className="flex flex-col items-center gap-3">
                  {stage.map((node) => (
                    <EvolutionChainNode key={node.speciesId} node={node} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : isLocked && showEvolution ? (
        <section aria-labelledby="evo-heading-locked" className="mt-10">
          <h2
            id="evo-heading-locked"
            className={`mb-4 ${sectionLabelSmSubtle}`}
          >
            {t("evolutionChainHeading")}
          </h2>
          <p className="text-sm text-zinc-400 dark:text-zinc-500">
            {t("lockedSectionHint")}
          </p>
        </section>
      ) : null}

      {!isLocked && forms.length > 0 && (
        <section aria-labelledby="forms-heading" className="mt-10">
          <h2
            id="forms-heading"
            className={`mb-4 ${sectionLabelSmSubtle}`}
          >
            {t("formsHeading")}
          </h2>
          <div className={colStack}>
            {forms.map((form) => (
              <FormBlock key={form.id} form={form} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
