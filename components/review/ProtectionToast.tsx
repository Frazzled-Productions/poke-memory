"use client";

import { useEffect } from "react";
import { useLatestRef } from "@/lib/hooks/useLatestRef";
import { useTranslations } from "next-intl";
import { cardPanel } from "@/lib/utils/class-names";
import { FloatingOverlay } from "@/components/ui/FloatingOverlay";

export type ProtectionToastKind = "earned" | "spent" | "earned-and-spent";

type Props = {
  kind: ProtectionToastKind;
  /** Current streak length - used in the spend/earned-and-spent message. */
  streakCount: number;
  onDismiss: () => void;
};

const DISMISS_AFTER_MS = 5000;

/**
 * Self-dismissing toast for streak-protection token events (#1438).
 *
 * Rendered when a token is earned, spent, or both in the same step.
 * Fires from `StreakBadge` which already runs `runStreakProtection` on mount
 * and on every STREAK_UPDATED_EVENT / SETTINGS_SAVED_EVENT.
 *
 * Uses `role="status"` / aria-live="polite" so screen readers announce
 * the message without interrupting current speech.
 *
 * `onDismiss` is read through a ref so that a fresh function identity from
 * the parent re-render does not restart the auto-dismiss timer.
 */
export function ProtectionToast({ kind, streakCount, onDismiss }: Props) {
  const t = useTranslations("review");

  const onDismissRef = useLatestRef(onDismiss);

  useEffect(() => {
    const timer = setTimeout(() => onDismissRef.current(), DISMISS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  let heading: string;
  let message: string;
  if (kind === "earned") {
    heading = t("tokenEarnedHeading");
    message = t("tokenEarned");
  } else if (kind === "earned-and-spent") {
    heading = t("tokenEarnedHeading");
    message = t("tokenEarnedAndSpent", { count: streakCount });
  } else {
    heading = t("tokenSpentHeading");
    message = t("tokenSpent", { count: streakCount });
  }

  return (
    <FloatingOverlay position="bottom">
      <div role="status" aria-live="polite" className="flex w-full justify-center">
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("tokenToastDismiss")}
          className={`pointer-events-auto motion-safe:animate-toast-in flex max-w-md items-start gap-3 text-left shadow-lg transition-transform hover:scale-[1.01] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${cardPanel}`}
        >
          <span
            aria-hidden="true"
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            <svg
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
            </svg>
          </span>
          <span className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-surface-muted">
              {heading}
            </span>
            <span className="text-sm text-surface-muted">{message}</span>
          </span>
        </button>
      </div>
    </FloatingOverlay>
  );
}
