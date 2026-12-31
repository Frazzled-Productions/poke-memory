"use client";

import { useTranslations } from "next-intl";
import { mutedText } from "@/lib/utils/class-names";

/**
 * Shared accessible error panel shown when `useSeed()` fails to fetch the
 * Pokémon seed data. Single source of truth across Practice, Pokédex,
 * Pasture, and the Pasture biome view (#2342).
 */
export function SeedLoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("practice");

  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-4 text-center"
    >
      <p className="text-lg font-semibold text-foreground">
        {t("seedLoadError")}
      </p>
      <p className={mutedText}>
        {t("seedLoadErrorBody")}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[44px] rounded-lg bg-theme-accent px-8 py-2 text-sm font-semibold text-theme-fg-on-primary transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] focus-visible:ring-offset-2"
      >
        {t("seedLoadRetry")}
      </button>
    </div>
  );
}
