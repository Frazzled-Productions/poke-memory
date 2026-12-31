"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import { DirectionBadge } from "@/components/review/DirectionBadge";
import { handleCardKey, useCardShortcuts } from "@/components/review/ReviewCardLayout";
import { speakName } from "@/lib/audio/tts";
import { playCry } from "@/lib/audio/cry";
import { loadSettings } from "@/lib/settings/persistence";
import type { UserSettings } from "@/lib/settings/persistence";
import { useLocalePokemonName } from "@/lib/i18n/useLocalePokemonName";
import { PICKER_SPRITE_SIZE } from "@/lib/sprites/sizes";

/**
 * Maps the tri-state delay setting to concrete millisecond values.
 *
 * Defensive default: any input that is not exactly "off" or "fast" returns
 * the "default" mapping (600 / 1200 ms). This handles `undefined` from
 * in-flight settings blobs that pre-date this field, and any unknown
 * future value, without throwing on the destructure at the call site.
 */
export function resolveReverseFeedbackDelayMs(
  setting: UserSettings["reverseFeedbackDelay"] | undefined,
): { correctMs: number; incorrectMs: number } {
  if (setting === "off") return { correctMs: 0, incorrectMs: 0 };
  if (setting === "fast") return { correctMs: 250, incorrectMs: 500 };
  return { correctMs: 600, incorrectMs: 1200 };
}

type Tile = SeedPokemon & { isCorrect: boolean };

type TileProps = {
  tile: Tile;
  /** 1-based position, used to label the tile before it is answered. */
  position: number;
  total: number;
  answered: boolean;
  selectedId: number | null;
  onTap: (tile: Tile) => void;
  tileClassName: (tile: Tile) => string;
};

/**
 * A single sprite tile in the 2×2 grid.
 *
 * Extracted as its own component so `useLocalePokemonName` can be called
 * unconditionally - hooks may not be called inside array maps (#1260 followup).
 */
function SpritePickerTile({ tile, position, total, answered, selectedId, onTap, tileClassName }: TileProps) {
  // eslint-disable-next-line no-restricted-syntax -- displayName is the English-fallback arg to useLocalePokemonName, not a direct render
  const { name: localeName } = useLocalePokemonName(tile.speciesId, tile.displayName);

  const t = useTranslations("review");

  // No name before answering: it would hand screen-reader users the answer.
  const ariaLabel = !answered
    ? t("spritePicker.optionLabel", { n: position, total })
    : tile.isCorrect
      ? `${localeName}${t("multipleChoice.correctSuffix")}`
      : tile.id === selectedId
        ? `${localeName}${t("multipleChoice.incorrectSuffix")}`
        : localeName;

  return (
    /* The button fills its grid cell (h-full w-full) so the 2×2 grid can
       absorb the available height on short viewports. The image uses
       max-h-full / w-auto / object-contain so it scales down inside the
       button without clipping. The intrinsic width/height props are kept
       at PICKER_SPRITE_SIZE so the image loader serves the correct WebP
       variant (#1839 followup, AGENTS.md sprite rules). */
    <button
      type="button"
      disabled={answered}
      aria-label={ariaLabel}
      onClick={() => onTap(tile)}
      className={`${tileClassName(tile)} flex min-h-[88px] min-w-0 items-center justify-center h-full w-full`}
    >
      <Image
        src={tile.spriteUrl}
        alt=""
        aria-hidden="true"
        width={PICKER_SPRITE_SIZE}
        height={PICKER_SPRITE_SIZE}
        loading="eager"
        className="aspect-square h-full w-full max-h-[120px] max-w-full object-contain md:max-h-full"
      />
    </button>
  );
}

/**
 * Fisher-Yates shuffle. Returns a new array; does not mutate the input.
 * Uses Math.random() so the order differs every time the function is called - 
 * the caller is responsible for calling it once per card presentation.
 */
export function fisherYatesShuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildTiles(target: SeedPokemon, distractors: readonly SeedPokemon[]): Tile[] {
  const all: Tile[] = [
    { ...target, isCorrect: true },
    ...distractors.map((d) => ({ ...d, isCorrect: false })),
  ];
  return fisherYatesShuffle(all);
}

type Props = {
  targetPokemon: SeedPokemon;
  distractors: readonly SeedPokemon[];
  onGrade: (correct: boolean) => void;
  /**
   * When true, plays the target Pokémon's cry at the moment the picker
   * enters the answered state (equivalent to the reveal moment on flip cards).
   * Silently skipped when `targetPokemon.cryUrl` is null.
   */
  playCryOnAnswer?: boolean;
  /**
   * When true, speaks the target Pokémon's name at the answer-feedback moment.
   * When both `playCryOnAnswer` and `speakNameOnAnswer` are true, the cry plays
   * first and the name is spoken via the `onEnded` callback - consistent with
   * the cry → TTS chaining in handleReveal on flip cards.
   */
  speakNameOnAnswer?: boolean;
};

export function SpritePicker({ targetPokemon, distractors, onGrade, playCryOnAnswer = false, speakNameOnAnswer = false }: Props) {
  const t = useTranslations("practice");
  const [answered, setAnswered] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Resolve the locale-aware target name for the prompt, TTS calls, and
  // feedback label. Falls back to the English displayName synchronously
  // until the locale sidecar loads (#1260 followup).
  const { name: targetLocaleName } = useLocalePokemonName(
    targetPokemon.speciesId,
    // eslint-disable-next-line no-restricted-syntax -- displayName is the English-fallback arg to useLocalePokemonName, not a direct render
    targetPokemon.displayName,
  );

  // Shuffle once at mount. The parent must remount this component (via a
  // changing `key`) on each card presentation so the order is fresh every time
  // the same card reappears as a learning-step replay or within-session review.
  const [tiles] = useState<Tile[]>(() => buildTiles(targetPokemon, distractors));

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  function handleTap(tile: Tile) {
    if (answered) return;
    setAnswered(true);
    setSelectedId(tile.id);

    // Play the target cry and/or speak the name at the answer-feedback moment - 
    // the reverse-card equivalent of the reveal moment on flip cards (#707, #731).
    // When both are enabled, chain TTS to fire after the cry ends, consistent
    // with the cry → TTS ordering in handleReveal on flip cards.
    // The locale-resolved name is passed to speakName so any text-based TTS
    // pronounces the locale name. The cry audio is language-neutral (it is the
    // in-game sound, not a pronunciation) so it plays regardless of locale.
    const speakAfterCry =
      speakNameOnAnswer ? () => speakName(targetLocaleName, targetPokemon.id) : undefined;

    if (playCryOnAnswer) {
      playCry(targetPokemon.cryUrl, 0.6, speakAfterCry);
    } else if (speakNameOnAnswer) {
      speakName(targetLocaleName, targetPokemon.id);
    }

    // Resolve the feedback delay from settings at tap time so changes made
    // in Settings take effect on the next tap without requiring a remount.
    const { correctMs, incorrectMs } = resolveReverseFeedbackDelayMs(
      loadSettings().reverseFeedbackDelay,
    );

    if (tile.isCorrect) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        onGrade(true);
      }, correctMs);
    } else {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        onGrade(false);
      }, incorrectMs);
    }
  }

  useCardShortcuts((e) =>
    handleCardKey(e, {
      onDigit: (index) => {
        const tile = tiles[index];
        if (tile) handleTap(tile);
      },
    }),
  );

  function tileClassName(tile: Tile): string {
    const base =
      "relative rounded-xl overflow-hidden border-4 transition-colors duration-150 " +
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-foreground " +
      "disabled:cursor-not-allowed";

    if (!answered) {
      return `${base} border-transparent hover:border-zinc-300 dark:hover:border-zinc-600 bg-zinc-100 dark:bg-zinc-800`;
    }

    if (tile.isCorrect) {
      return `${base} border-green-500 bg-green-50 dark:bg-green-950/30`;
    }
    if (tile.id === selectedId) {
      return `${base} border-red-500 bg-red-50 dark:bg-red-950/30`;
    }
    return `${base} border-transparent bg-zinc-100 dark:bg-zinc-800 opacity-50`;
  }

  return (
    /* self-stretch h-full min-h-0 override the ReviewCardLayout card-region
       wrapper's items-center so this child FILLS the available height rather
       than being centred at its natural height. Without self-stretch the
       wrapper's cross-axis centring keeps SpritePicker at its natural 2×2
       size, so the internal flex-1 min-h-0 chain never gets a constrained
       height to shrink within - the grid stays full-size and the top
       queue-state pill + bottom controls get clipped by overflow-hidden
       (#1840 followup). */
    <div className="flex self-stretch h-full min-h-0 flex-col items-center gap-2 md:gap-4 w-full">
      {/* flex-none chrome: badge, name prompt, feedback */}
      <div className="flex-none">
        <DirectionBadge direction="reverse" />
      </div>
      {/* Name prompt */}
      <div className="flex-none flex max-w-full items-center justify-center gap-2">
        <p className="min-w-0 break-words text-center text-2xl sm:text-3xl font-semibold tracking-wide capitalize text-foreground">
          {targetLocaleName}
        </p>
        <button
          type="button"
          aria-label={t("hearName", { name: targetLocaleName })}
          onClick={() => speakName(targetLocaleName, targetPokemon.id)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        >
          🔊
        </button>
      </div>

      {/* 2×2 sprite tile grid - flex-1 min-h-[168px] absorbs remaining height
          on normal viewports while preventing tiles from collapsing to slivers
          under AX5 large-text scaling. Explicit grid-rows-2 locks all four cell
          tracks before sprites load so image decode never shifts sibling buttons. */}
      <div
        className="flex-1 min-h-[200px] grid grid-cols-2 grid-rows-2 gap-3 w-full"
        role="group"
        aria-label={t("whichPokemon", { name: targetLocaleName })}
      >
        {tiles.map((tile, index) => (
          <SpritePickerTile
            key={tile.id}
            tile={tile}
            position={index + 1}
            total={tiles.length}
            answered={answered}
            selectedId={selectedId}
            onTap={handleTap}
            tileClassName={tileClassName}
          />
        ))}
      </div>

      {/* Feedback label - announced to screen readers after answering */}
      <div aria-live="polite" aria-atomic="true" className="flex-none min-h-[1.5rem]">
        {answered && selectedId !== null && (
          <p className="text-sm font-medium text-center text-zinc-600 dark:text-zinc-300">
            {tiles.find((tile) => tile.id === selectedId)?.isCorrect
              ? t("correct")
              : t("correctAnswerWas", { name: targetLocaleName })}
          </p>
        )}
      </div>
    </div>
  );
}
