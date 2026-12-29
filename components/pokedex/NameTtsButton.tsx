"use client";

import { useTranslations } from "next-intl";
import { speakName } from "@/lib/audio/tts";

interface NameTtsButtonProps {
  name: string;
  id?: number | null;
  /**
   * Visual size variant.
   * - `"reveal"` (default): large standalone button shown next to the revealed
   *   Pokémon name (h-11 w-11).
   * - `"inline"`: compact button embedded inside a prompt sentence (h-7 w-7,
   *   aligned to the surrounding text baseline, with the hit area extended to
   *   44x44 px so the sentence's line height is unchanged).
   */
  size?: "reveal" | "inline";
}

/** Class shared with `REVEAL_SPEAK_BUTTON_CLASS` in the evolution card layout. */
export const REVEAL_SPEAK_BUTTON_CLASS =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200";

/** Class shared with `INLINE_SPEAK_BUTTON_CLASS` in the evolution card layout. */
export const INLINE_SPEAK_BUTTON_CLASS =
  "relative ml-1 inline-flex h-7 w-7 items-center justify-center rounded-full align-middle after:absolute after:-inset-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200";

const SIZE_CLASSES: Record<"reveal" | "inline", string> = {
  reveal: REVEAL_SPEAK_BUTTON_CLASS,
  inline: INLINE_SPEAK_BUTTON_CLASS,
};

const ICON_SIZE_CLASSES: Record<"reveal" | "inline", string> = {
  reveal: "h-5 w-5",
  inline: "h-4 w-4",
};

export function NameTtsButton({ name, id, size = "reveal" }: NameTtsButtonProps) {
  const t = useTranslations("practice");
  return (
    <button
      type="button"
      aria-label={t("hearName", { name })}
      onClick={() => speakName(name, id)}
      className={SIZE_CLASSES[size]}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={ICON_SIZE_CLASSES[size]}
        aria-hidden="true"
      >
        <path d="M11 5 6 9H3v6h3l5 4V5z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M18.5 5.5a9 9 0 0 1 0 13" />
      </svg>
    </button>
  );
}
