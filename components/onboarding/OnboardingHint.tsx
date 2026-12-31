"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  DEFAULT_ONBOARDING,
  SETTINGS_SAVED_EVENT,
  loadSettings,
  saveSettings,
  type OnboardingFlags,
} from "@/lib/settings/persistence";

type Tone = "hint" | "callout";

/** Extract the boolean-valued keys of OnboardingFlags - only dismissal flags
 *  are valid ids for OnboardingHint (non-boolean fields like counters are not). */
type OnboardingBooleanKey = {
  [K in keyof OnboardingFlags]: OnboardingFlags[K] extends boolean ? K : never;
}[keyof OnboardingFlags];

type Props = {
  id: OnboardingBooleanKey;
  /** Optional bold lead displayed above the body. */
  title?: string;
  children: React.ReactNode;
  /** Optional CTA link rendered as a primary button. */
  ctaHref?: string;
  ctaLabel?: string;
  /**
   * Optional CTA action rendered as a primary button. Use instead of `ctaHref`
   * when the call-to-action triggers an in-page action (e.g. expanding a
   * collapsible) rather than navigating to a URL.
   */
  ctaOnClick?: () => void;
  /**
   * `"hint"` = inline tip (default). `"callout"` = larger card used for the
   * home-page welcome message.
   */
  tone?: Tone;
  /**
   * When true, applies floating-overlay elevation and pointer-events-auto so
   * the hint floats cleanly above the Practice board without shifting layout.
   */
  floating?: boolean;
};

const TONE_CLASSES: Record<Tone, string> = {
  hint: "border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900",
  callout:
    "border-[var(--theme-secondary)] bg-surface-raised shadow-sm",
};

export function OnboardingHint({
  id,
  title,
  children,
  ctaHref,
  ctaLabel,
  ctaOnClick,
  tone = "hint",
  floating = false,
}: Props) {
  // `null` until we've read localStorage. Rendering `null` during the first
  // paint avoids a flash of the hint on dismissed surfaces; the brief delay
  // is only the time it takes for `useEffect` to run after hydration.
  const t = useTranslations("onboarding");
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    const sync = () => {
      const settings = loadSettings();
      // Defensive: stub-mocked settings in unrelated tests may omit `onboarding`.
      setDismissed(settings.onboarding?.[id] ?? false);
    };
    sync();
    // Pick up resets and cross-surface dismissals from the same tab. The
    // SETTINGS_SAVED_EVENT is dispatched by `saveSettings` on every write.
    window.addEventListener(SETTINGS_SAVED_EVENT, sync);
    return () => {
      window.removeEventListener(SETTINGS_SAVED_EVENT, sync);
    };
  }, [id]);

  if (dismissed !== false) return null;

  function handleDismiss() {
    const settings = loadSettings();
    // Defensive: stub-mocked or pre-#433 settings may omit `onboarding`.
    // DEFAULT_ONBOARDING is the canonical full shape, so spreading from it
    // keeps any flag added later (e.g. #702) present after a dismissal.
    const onboarding = settings.onboarding ?? { ...DEFAULT_ONBOARDING };
    saveSettings({
      ...settings,
      onboarding: { ...onboarding, [id]: true },
    });
    setDismissed(true);
  }

  const padding = tone === "callout" ? "px-5 py-4" : "px-4 py-3";
  const titleClass =
    tone === "callout"
      ? "text-base font-semibold text-surface-fg"
      : "text-sm font-semibold text-zinc-900 dark:text-zinc-100";
  const bodyClass =
    tone === "callout"
      ? "mt-1 text-sm text-surface-muted"
      : "mt-0.5 text-xs text-zinc-600 dark:text-zinc-400";

  return (
    <div
      role="note"
      aria-label={title ?? t("hintAriaLabel")}
      className={`relative w-full rounded-xl border ${padding} ${TONE_CLASSES[tone]} ${floating ? "pointer-events-auto max-w-md shadow-lg ring-1 ring-black/5 dark:ring-white/10" : ""}`.trim()}
    >
      <button
        type="button"
        onClick={handleDismiss}
        aria-label={t("dismissHintAriaLabel")}
        className="group absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-lg focus-visible:outline-none"
      >
        <span
          aria-hidden="true"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors group-hover:bg-zinc-200 group-hover:text-zinc-700 group-focus-visible:ring-2 group-focus-visible:ring-zinc-500 dark:text-zinc-400 dark:group-hover:bg-zinc-800 dark:group-hover:text-zinc-200"
        >
          ×
        </span>
      </button>
      <div className="pr-9">
        {title && <p className={titleClass}>{title}</p>}
        <div className={bodyClass}>{children}</div>
        {ctaOnClick && ctaLabel ? (
          <button
            type="button"
            onClick={ctaOnClick}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2"
          >
            {ctaLabel}
          </button>
        ) : (
          ctaHref &&
          ctaLabel && (
            <Link
              href={ctaHref}
              className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2"
            >
              {ctaLabel}
            </Link>
          )
        )}
      </div>
    </div>
  );
}
