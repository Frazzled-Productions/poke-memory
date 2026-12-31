"use client";

import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth/AuthContext";
import { FloatingOverlay } from "@/components/ui/FloatingOverlay";

/**
 * Top-of-page floating alert shown when an account switch cannot proceed
 * because the previous account's local storage could not be archived or
 * cleared (#2477). Renders nothing on every normal load.
 */
export function AccountSwitchErrorBanner() {
  const { accountSwitchFailed } = useAuth();
  const t = useTranslations("auth");

  if (!accountSwitchFailed) return null;

  return (
    <FloatingOverlay position="top">
      <div
        role="alert"
        data-testid="account-switch-error-banner"
        className="pointer-events-auto w-full max-w-lg rounded-xl border border-red-300 bg-red-50/95 px-4 py-3 shadow-lg backdrop-blur-sm dark:border-red-800 dark:bg-red-950/95"
      >
        <p className="text-sm leading-snug text-red-800 dark:text-red-200">
          {t("accountSwitchFailed")}
        </p>
      </div>
    </FloatingOverlay>
  );
}
