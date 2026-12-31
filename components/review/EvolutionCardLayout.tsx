"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import type { PokemonFact } from "@/lib/pokemon/facts";
import { DirectionBadge } from "@/components/review/DirectionBadge";
import { NameTtsButton } from "@/components/pokedex/NameTtsButton";
import type { CardDirection } from "@/components/review/DirectionBadge";
import { useLocalePokemonName } from "@/lib/i18n/useLocalePokemonName";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import {
  CARD_FACT_LABEL,
  CardSpotlight,
  FLASHCARD_SHELL,
} from "@/components/review/ReviewCardLayout";
import { PRACTICE_SPRITE_SIZE } from "@/lib/sprites/sizes";

// Intrinsic size is PRACTICE_SPRITE_SIZE so the loader serves the right WebP
// variant; explicit square dimensions match PLACEHOLDER_CLASS so neither side
// shifts before decode or on reveal (#1839 followup).
export const SPRITE_CLASS =
  "aspect-square h-20 w-20 max-h-[96px] max-w-[96px] object-contain sm:h-24 sm:w-24 md:h-48 md:w-48 md:max-h-[192px] md:max-w-[192px]";
export const ARROW_CLASS =
  "text-2xl font-semibold text-zinc-400 dark:text-zinc-500 md:text-5xl";
export const PLACEHOLDER_CLASS =
  "flex h-20 w-20 max-h-[96px] max-w-[96px] items-center justify-center rounded-2xl border-2 border-dashed border-zinc-300 text-2xl font-semibold text-zinc-400 sm:h-24 sm:w-24 md:h-48 md:w-48 md:max-h-[192px] md:max-w-[192px] md:text-5xl dark:border-zinc-700 dark:text-zinc-600";

type Props = {
  /** Badge direction - determines which `DirectionBadge` label is shown. */
  direction: Extract<CardDirection, "evolution" | "reverse-evolution">;
  /** The full prompt sentence, including any inline TTS button. */
  prompt: ReactNode;
  /**
   * Optional small muted caption rendered below the prompt (e.g. the
   * random-evolution note on Wurmple's forward card, #1932). Visible both
   * before and after reveal.
   */
  note?: ReactNode;
  /**
   * Which side of the arrow is hidden before reveal.
   * - `"post"`: pre-evo is always visible; post-evo is hidden until reveal.
   * - `"pre"`: post-evo is always visible; pre-evo is hidden until reveal.
   */
  hiddenSide: "pre" | "post";
  preEvoSpriteUrl: string;
  /** English fallback name for the pre-evolution Pokémon. */
  preEvoName: string;
  /** Species ID for the pre-evolution - used to resolve locale-aware name. */
  preEvoId?: number | null;
  postEvoSpriteUrl: string;
  /** English fallback name for the post-evolution Pokémon. */
  postEvoName: string;
  /** Species ID for the post-evolution - used to resolve locale-aware name. */
  postEvoId?: number | null;
  /** Name of the Pokémon shown after reveal in the answer row. */
  answerName: string;
  /** Numeric ID of the answer Pokémon, used for TTS and locale resolution. */
  answerId?: number | null;
  revealed: boolean;
  fact?: PokemonFact | null;
};

/**
 * Shared layout for both directions of `EvolutionCard`.
 *
 * Both directions are identical except for:
 *   - The prompt sentence (passed as `prompt`).
 *   - The direction badge (`direction`).
 *   - Which side of the arrow holds the hidden/revealed sprite (`hiddenSide`).
 *
 * The always-visible sprite gets the `preload` prop; the hidden/revealed
 * sprite does not, matching the original per-card behaviour.
 *
 * Locale-aware names are resolved internally via `useLocalePokemonName` so
 * that switching `pokemonNameLocale` in Settings updates in-flight cards
 * without requiring a session rebuild (#1260).
 */
export function EvolutionCardLayout({
  direction,
  prompt,
  note,
  hiddenSide,
  preEvoSpriteUrl,
  preEvoName,
  preEvoId,
  postEvoSpriteUrl,
  postEvoName,
  postEvoId,
  answerName,
  answerId,
  revealed,
  fact,
}: Props) {
  // Resolve locale-aware names at render time so locale changes take effect
  // immediately without a session rebuild. The English name is always used as
  // a synchronous fallback.
  const { locale } = usePokemonLocaleContext();
  const { name: resolvedPreEvoName, transliteration: preTransliteration } = useLocalePokemonName(
    preEvoId ?? undefined,
    preEvoName,
  );
  const { name: resolvedPostEvoName, transliteration: postTransliteration } = useLocalePokemonName(
    postEvoId ?? undefined,
    postEvoName,
  );
  // The answer name is the locale-resolved name for whichever side is revealed.
  // We re-derive it from the already-resolved names rather than calling the
  // hook a third time, since answerId always matches either preEvoId or postEvoId.
  const resolvedAnswerName =
    answerId != null && answerId === preEvoId
      ? resolvedPreEvoName
      : answerId != null && answerId === postEvoId
        ? resolvedPostEvoName
        : answerName;
  const answerTransliteration =
    answerId != null && answerId === preEvoId
      ? preTransliteration
      : answerId != null && answerId === postEvoId
        ? postTransliteration
        : null;

  // The always-visible sprite gets `preload` for LCP; the hidden/revealed
  // sprite does not - preserving the original per-card behaviour.
  const preEvoImg = (
    <Image
      src={preEvoSpriteUrl}
      alt={resolvedPreEvoName}
      width={PRACTICE_SPRITE_SIZE}
      height={PRACTICE_SPRITE_SIZE}
      preload={hiddenSide !== "pre"}
      className={SPRITE_CLASS}
    />
  );

  const postEvoImg = (
    <Image
      src={postEvoSpriteUrl}
      alt={resolvedPostEvoName}
      width={PRACTICE_SPRITE_SIZE}
      height={PRACTICE_SPRITE_SIZE}
      preload={hiddenSide !== "post"}
      className={SPRITE_CLASS}
    />
  );

  const placeholder = (
    <div className={PLACEHOLDER_CLASS} aria-hidden="true">
      ?
    </div>
  );

  return (
    <div className={`flex flex-col items-center gap-2 md:gap-4 ${FLASHCARD_SHELL}`}>
      <DirectionBadge direction={direction} />
      <p className="text-base font-semibold text-surface-fg sm:text-lg">
        {prompt}
      </p>
      {note}
      <CardSpotlight>
        <div
          className="flex items-center justify-center gap-3 sm:gap-6"
        >
          {/* Left side: hidden when hiddenSide === "pre" and not yet revealed */}
          {hiddenSide === "pre" ? (revealed ? preEvoImg : placeholder) : preEvoImg}
          <span aria-hidden="true" className={ARROW_CLASS}>
            →
          </span>
          {/* Right side: hidden when hiddenSide === "post" and not yet revealed */}
          {hiddenSide === "post" ? (revealed ? postEvoImg : placeholder) : postEvoImg}
        </div>
      </CardSpotlight>
      {/*
        Reserve the revealed-state height (name row + fact, ~7rem worst case)
        in the unrevealed state too, so the card's bounding box is constant
        across reveal. Lets the parent region keep the card centred without
        the sprite drifting upward when Reveal grows the answer area (#1104).
      */}
      <div
        className="min-h-[min(5.25rem,88px)] sm:min-h-[min(7rem,112px)] flex w-full flex-col items-center justify-center"
        aria-live="polite"
        aria-atomic="true"
      >
        {revealed ? (
          <div className="flex w-full flex-col items-center motion-safe:animate-card-rise">
            <div className="flex items-center gap-2">
              <div className="flex flex-col items-center">
                <span
                  lang={answerTransliteration ? locale : undefined}
                  className="text-2xl font-semibold tracking-wide capitalize text-surface-fg sm:text-3xl"
                >
                  {resolvedAnswerName}
                </span>
                {answerTransliteration && (
                  <span lang={`${locale.split("-")[0]}-Latn`} className="text-sm text-surface-muted">
                    {answerTransliteration}
                  </span>
                )}
              </div>
              <NameTtsButton name={resolvedAnswerName} id={answerId} size="reveal" />
            </div>
            {fact && (
              <div className="w-full mt-1 text-center md:mt-2">
                <span className={CARD_FACT_LABEL}>
                  {fact.label}
                </span>
                <p className="mt-0.5 text-sm text-surface-muted max-w-xs mx-auto">
                  {fact.value}
                </p>
              </div>
            )}
          </div>
        ) : (
          <p
            className="text-3xl font-semibold tracking-wide text-zinc-300 dark:text-zinc-600 select-none"
            aria-hidden="true"
          >
            ???
          </p>
        )}
      </div>
    </div>
  );
}
