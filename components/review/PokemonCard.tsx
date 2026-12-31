"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import type { PokemonFact } from "@/lib/pokemon/facts";
import { DirectionBadge } from "@/components/review/DirectionBadge";
import { NameTtsButton } from "@/components/pokedex/NameTtsButton";
import { useLocalePokemonName } from "@/lib/i18n/useLocalePokemonName";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import {
  CARD_FACT_LABEL,
  CardSpotlight,
  FLASHCARD_SHELL,
  PROMPT_SPRITE_CLASS,
} from "@/components/review/ReviewCardLayout";
import { PRACTICE_SPRITE_SIZE } from "@/lib/sprites/sizes";

type Props = {
  spriteUrl: string;
  name: string;
  revealed: boolean;
  fact?: PokemonFact | null;
  /** Which direction this card is being rendered for. Determines the badge. */
  direction?: "name" | "cry";
  id?: number | null;
};

export function PokemonCard({ spriteUrl, name, revealed, fact, direction = "name", id }: Props) {
  // Resolve locale-aware name from the sidecar when the languages Labs flag is
  // on (#1260). Falls back to the English `name` prop synchronously.
  const localeName = useLocalePokemonName(id ?? undefined, name);
  const displayName = localeName.name;
  const { locale } = usePokemonLocaleContext();
  const t = useTranslations("review");
  // A transliteration means the name really is in the CJK locale (not the
  // English fallback), so it is safe to tag it.
  const nameLang = localeName.transliteration ? locale : undefined;

  return (
    <div className={`flex flex-col items-center gap-1 md:gap-4 ${FLASHCARD_SHELL}`}>
      <DirectionBadge direction={direction} />
      {/* The intrinsic width/height serve the correct WebP variant from the
          image loader. Explicit aspect-square + fixed responsive box reserve
          the painted geometry before decode (zero CLS), while max-h-36 on
          mobile shrinks to fit short viewports (iPhone SE). (#1839 followup) */}
      <CardSpotlight>
        <Image
          src={spriteUrl}
          alt={revealed ? displayName : t("hiddenSpriteAlt")}
          width={PRACTICE_SPRITE_SIZE}
          height={PRACTICE_SPRITE_SIZE}
          preload
          className={PROMPT_SPRITE_CLASS}
        />
      </CardSpotlight>
      {/*
        Reserve the revealed-state height (name row + transliteration + fact,
        ~9rem worst case) in the unrevealed state too, so the card's bounding
        box is the same height either way (#1104).
      */}
      <div className="min-h-[min(5.25rem,88px)] sm:min-h-[min(7rem,112px)] flex w-full flex-col items-center justify-center" aria-live="polite">
        {revealed ? (
          <div className="flex w-full flex-col items-center motion-safe:animate-card-rise">
            <div className="flex max-w-full items-center gap-2">
              <div className="flex min-w-0 flex-col items-center">
                <p lang={nameLang} className="max-w-full break-words text-center text-2xl sm:text-3xl font-semibold tracking-wide capitalize text-surface-fg">
                  {displayName}
                </p>
                {/* Transliteration aid (rōmaji / pinyin) when locale is non-Latin */}
                {localeName.transliteration && (
                  <p lang={`${locale.split("-")[0]}-Latn`} className="mt-0.5 text-sm text-surface-muted">
                    {localeName.transliteration}
                  </p>
                )}
              </div>
              <NameTtsButton name={displayName} id={id} size="reveal" />
            </div>
            {fact && (
              <div className="mt-1 text-center md:mt-2">
                <span className={CARD_FACT_LABEL}>
                  {fact.label}
                </span>
                <p className="mt-0.5 text-sm text-surface-muted max-w-xs">{fact.value}</p>
              </div>
            )}
          </div>
        ) : (
          <p className="text-3xl font-semibold tracking-wide text-zinc-300 dark:text-zinc-600 select-none">
            ???
          </p>
        )}
      </div>
    </div>
  );
}
