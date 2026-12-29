"use client";

import React from "react";
import Image from "next/image";
import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import {
  pickPair,
  shufflePair,
  scoreGuess,
  type StatKey,
} from "@/lib/minigame/higherOrLower";
import { loadSettings, saveSettings } from "@/lib/settings/persistence";
import { decodeSpriteUrls } from "@/lib/sprites/decode";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import { mutedTextXs } from "@/lib/utils/class-names";
import { claimKey, useCardShortcuts } from "@/components/review/ReviewCardLayout";
import { POKEDEX_FORM_SPRITE_SIZE } from "@/lib/sprites/sizes";
import { useLocalePokemonName } from "@/lib/i18n/useLocalePokemonName";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";

type Phase = "picking" | "revealed";
type LastResult = "correct" | "wrong" | "tie" | null;

type Pair = {
  left: SeedPokemon;
  right: SeedPokemon;
  stat: StatKey;
};

// Stat names reuse the Pokédex detail page's catalogue keys.
const STAT_LABEL_KEY = {
  hp: "statHp",
  attack: "statAttack",
  defense: "statDefense",
  specialAttack: "statSpAtk",
  specialDefense: "statSpDef",
  speed: "statSpeed",
} as const satisfies Record<StatKey, string>;

type PokemonTileProps = {
  pokemon: SeedPokemon;
  stat: StatKey;
  phase: Phase;
  onPick: () => void;
  highlight: "winner" | "loser" | "tie" | null;
  /** Optional ref forwarded to the tile root button element. Used to move
   *  focus to the first tile when the game view is entered (#1882). */
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
};

function PokemonTile({ pokemon, stat, phase, onPick, highlight, buttonRef }: PokemonTileProps) {
  const statVal = pokemon.stats[stat];
  const { locale } = usePokemonLocaleContext();
  // eslint-disable-next-line no-restricted-syntax -- English fallback arg, not a direct render
  const { name: localeName } = useLocalePokemonName(pokemon.speciesId, pokemon.displayName);

  let ringClass = "";
  if (highlight === "winner")
    ringClass = "ring-2 ring-green-500";
  else if (highlight === "loser")
    ringClass = "ring-2 ring-red-400";
  else if (highlight === "tie")
    ringClass = "ring-2 ring-yellow-400";

  return (
    /* flex-1: the tile fills half the available width (flex-1 in the row
       direction). It is content-height (no h-full) and the parent row uses
       items-center, so the tile sizes to its sprite + name + stat rather than
       stretching to the full tall card-position height (#1889). Content height
       is deterministic and non-zero, so the Webkit zero-height stretch bug that
       #1837's h-full guarded against does not apply here. justify-center keeps
       the content centred within the tile. */
    <button
      ref={buttonRef}
      type="button"
      onClick={onPick}
      disabled={phase === "revealed"}
      className={[
        "flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-4 transition-colors",
        "hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2",
        "disabled:cursor-default disabled:hover:bg-zinc-50",
        "dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:disabled:hover:bg-zinc-900",
        ringClass,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={localeName}
    >
      {/* Sprite fixed at h-24 / sm:h-32 so the content-height tile has a
          consistent, sensible size (no longer stretched to the full card-position
          height). max-w-full keeps it inside the tile; object-contain preserves
          aspect ratio (#1889). */}
      {/* unoptimized: sprites are self-hosted static PNGs; keeping the URL
          identical to what decodeSpriteUrls warms means the decode pre-warm
          prevents names swapping before the sprite has loaded (#879). */}
      <Image
        src={pokemon.spriteUrl}
        alt={localeName}
        width={POKEDEX_FORM_SPRITE_SIZE}
        height={POKEDEX_FORM_SPRITE_SIZE}
        className="h-24 w-auto max-w-full object-contain sm:h-32"
        unoptimized
      />
      <p
        className="flex-none text-sm font-semibold capitalize text-foreground"
        lang={locale !== "en" ? locale : undefined}
      >
        {localeName}
      </p>
      {phase === "revealed" ? (
        <p className="flex-none text-lg font-bold tabular-nums text-foreground">{statVal}</p>
      ) : (
        <p className="flex-none text-lg font-bold text-zinc-300 dark:text-zinc-600 select-none">?</p>
      )}
    </button>
  );
}

type Props = {
  seenPokemon: SeedPokemon[];
  /**
   * Optional ref forwarded to the first (left) tile button so the parent can
   * move focus to it when entering the game view (#1882).
   */
  firstTileRef?: React.RefObject<HTMLButtonElement | null>;
};

export function HigherOrLowerGame({ seenPokemon, firstTileRef }: Props) {
  const t = useTranslations("review");
  const tPokedex = useTranslations("pokedex");
  const [pair, setPair] = useState<Pair | null>(null);
  const [phase, setPhase] = useState<Phase>("picking");
  const [streak, setStreak] = useState(0);
  const [bestScore, setBestScore] = useState(0);
  const [lastResult, setLastResult] = useState<LastResult>(null);
  // True while sprite decode is in-flight; prevents a second click from racing.
  const [transitioning, setTransitioning] = useState(false);

  // resultBlockRef retained as a no-op fallback - the layout now pins the
  // action button as flex-none so it is always visible without scrolling
  // (#1837). The scrollIntoView workaround from #1447 has been removed.
  const resultBlockRef = useRef<HTMLDivElement | null>(null);

  const canPlay = seenPokemon.length >= 2;

  useEffect(() => {
    if (!canPlay) return;
    // Guard against re-running when React re-shows a preserved route segment
    // (e.g. tab away + back). pair is null only on the very first mount, so
    // this check makes the initialisation idempotent - an in-progress or
    // game-over state is never clobbered by a re-show (#887).
    // bestScore is similarly guarded: re-reading settings on re-show would
    // overwrite an in-session high score before the user has acknowledged it.
    if (pair) return;
    setBestScore(loadSettings().miniGameBestScore);
    setPair(shufflePair(pickPair(seenPokemon)));
    // pair is in deps so the lint rule is satisfied; the guard above ensures
    // we only act when pair is null (i.e. first mount only).
    // canPlay, seenPokemon, loadSettings, shufflePair, and pickPair are
    // intentionally omitted: seenPokemon is stable for the component lifetime
    // (memoised at the call site), canPlay is derived from it, and the
    // imported functions are module-level constants - none of them change, so
    // adding them would not change behaviour but would risk re-triggering the
    // effect (and therefore clobbering game state) if the reference ever
    // shifts at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair]);

  const handlePick = useCallback(
    (side: "left" | "right") => {
      if (!pair || phase !== "picking") return;

      const { correct, tie } = scoreGuess(pair.left, pair.right, pair.stat, side);

      if (!correct) {
        setPhase("revealed");
        setLastResult("wrong");
      } else {
        const newStreak = streak + 1;
        setStreak(newStreak);
        // Persist the new best immediately so a tab-close or navigation away
        // before "Play again" is clicked does not lose the achievement.
        if (newStreak > bestScore) {
          saveSettings({ ...loadSettings(), miniGameBestScore: newStreak });
          setBestScore(newStreak);
        }
        setPhase("revealed");
        setLastResult(tie ? "tie" : "correct");
      }
    },
    [pair, phase, streak, bestScore],
  );

  useCardShortcuts((e) => {
    if (!pair || phase !== "picking") return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    claimKey(e);
    handlePick(e.key === "ArrowLeft" ? "left" : "right");
  });

  const handleNext = useCallback(() => {
    if (transitioning) return;
    const nextPair = shufflePair(pickPair(seenPokemon));
    setTransitioning(true);
    void decodeSpriteUrls([nextPair.left.spriteUrl, nextPair.right.spriteUrl]).then(() => {
      setPair(nextPair);
      setPhase("picking");
      setLastResult(null);
      setTransitioning(false);
    });
  }, [seenPokemon, transitioning]);

  const handlePlayAgain = useCallback(() => {
    if (transitioning) return;
    const nextPair = shufflePair(pickPair(seenPokemon));
    setTransitioning(true);
    void decodeSpriteUrls([nextPair.left.spriteUrl, nextPair.right.spriteUrl]).then(() => {
      // Reset streak atomically with the new pair so the game-over banner
      // ("Game over - streak of N!") keeps showing the correct value during
      // the decode window and only disappears when all state flips together.
      setStreak(0);
      setPair(nextPair);
      setPhase("picking");
      setLastResult(null);
      setTransitioning(false);
    });
  }, [seenPokemon, transitioning]);

  if (!canPlay || !pair) return null;

  const emphasise = (chunks: React.ReactNode) => (
    <span className="font-semibold text-foreground">{chunks}</span>
  );
  const leftVal = pair.left.stats[pair.stat];
  const rightVal = pair.right.stats[pair.stat];

  function tileHighlight(side: "left" | "right"): "winner" | "loser" | "tie" | null {
    if (phase !== "revealed") return null;
    if (lastResult === "tie") return "tie";
    const isWinningSide =
      side === "left" ? leftVal > rightVal : rightVal > leftVal;
    return isWinningSide ? "winner" : "loser";
  }

  return (
    <section
      aria-label={t("higherOrLower.sectionAriaLabel")}
      className="flex flex-col flex-1 min-h-0 w-full max-w-sm mx-auto"
    >
      {/* flex-none: streak/best counters always visible, do not shrink. */}
      <div className={`flex-none flex justify-between w-full ${mutedTextXs} tabular-nums mb-3`}>
        <span>
          {t.rich("higherOrLower.streak", { count: streak, value: emphasise })}
        </span>
        <span>
          {t.rich("higherOrLower.best", { count: bestScore, value: emphasise })}
        </span>
      </div>

      {/* flex-none: stat prompt always visible. */}
      <p className="flex-none text-base font-medium text-foreground text-center mb-3">
        {t.rich("higherOrLower.prompt", {
          stat: tPokedex(STAT_LABEL_KEY[pair.stat]),
          value: (chunks) => <span className="font-bold">{chunks}</span>,
        })}
      </p>

      {/* flex-1 min-h-0: the tiles region absorbs the remaining height and can
          shrink on short viewports (e.g. iPhone SE) so the pinned footer stays
          on-screen. items-center sizes the tiles to their content and centres
          them vertically instead of stretching them to the full (tall)
          card-position height, which left a large empty band below the sprites
          (#1889). overflow-hidden is intentionally omitted: it caused Webkit to
          lose the height context for the tile buttons (#1837); the sprite size
          cap prevents overflow instead. */}
      <div className="flex flex-1 min-h-0 items-center gap-3">
        <PokemonTile
          pokemon={pair.left}
          stat={pair.stat}
          phase={phase}
          onPick={() => handlePick("left")}
          highlight={tileHighlight("left")}
          buttonRef={firstTileRef}
        />
        <PokemonTile
          pokemon={pair.right}
          stat={pair.stat}
          phase={phase}
          onPick={() => handlePick("right")}
          highlight={tileHighlight("right")}
        />
      </div>

      {/* flex-none: result message and action button are always pinned at the
          bottom of the game section so the user never needs to scroll to reach
          them (#1837). min-h-[72px] reserves space so there is no layout shift
          on reveal. pointer-events-none in the picking phase prevents Webkit
          from routing clicks intended for the tile buttons to this placeholder
          div (empty but hit-testable on Webkit, #1837). */}
      <div
        ref={resultBlockRef}
        className={`flex-none flex flex-col items-center gap-3 w-full pt-3 pb-2 min-h-[72px] justify-center${phase !== "revealed" ? " pointer-events-none" : ""}`}
      >
        {/* Always mounted, so screen readers register it before the result
            is injected. */}
        <div aria-live="polite" aria-atomic="true">
          {lastResult === "correct" && (
            <p className="text-sm font-medium text-green-700 dark:text-green-400">
              {t("typedEntry.correct")}
            </p>
          )}
          {lastResult === "tie" && (
            <p className="text-sm font-medium text-yellow-700 dark:text-yellow-400">
              {t("higherOrLower.tie")}
            </p>
          )}
          {lastResult === "wrong" && (
            <p className="text-sm font-medium text-red-700 dark:text-red-400">
              {t("higherOrLower.gameOver", { count: streak })}
            </p>
          )}
        </div>
        {phase === "revealed" && lastResult !== null && (
          <>
            {lastResult === "wrong" ? (
              <button
                type="button"
                onClick={handlePlayAgain}
                disabled={transitioning}
                className="min-h-[44px] rounded-lg bg-foreground px-6 py-2 text-sm font-semibold text-background transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 disabled:opacity-50"
              >
                {t("higherOrLower.playAgain")}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleNext}
                disabled={transitioning}
                className="min-h-[44px] rounded-lg bg-foreground px-6 py-2 text-sm font-semibold text-background transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 disabled:opacity-50"
              >
                {t("higherOrLower.nextPair")}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
