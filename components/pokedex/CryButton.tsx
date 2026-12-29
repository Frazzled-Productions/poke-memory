"use client";

import { useTranslations } from "next-intl";
import { playCry } from "@/lib/audio/cry";

interface CryButtonProps {
  cryUrl: string | null;
  label: string;
}

const BUTTON_CLASS =
  "flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:bg-zinc-800/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2";

export function CryButton({ cryUrl, label }: CryButtonProps) {
  const t = useTranslations("pokedex");
  const tPractice = useTranslations("practice");

  if (!cryUrl) return null;

  return (
    <button
      type="button"
      aria-label={t("playCryAriaLabel", { name: label })}
      onClick={() => playCry(cryUrl)}
      className={BUTTON_CLASS}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
      {tPractice("playCry")}
    </button>
  );
}
