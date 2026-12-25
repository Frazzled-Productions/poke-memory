"use client";

import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth/AuthContext";

/**
 * Top-of-page alert shown when an account switch cannot proceed because the
 * previous account's local storage could not be archived or cleared (#2477).
 * Renders nothing on every normal load.
 */
export function AccountSwitchErrorBanner() {
  const { accountSwitchFailed } = useAuth();
  const t = useTranslations("auth");

  if (!accountSwitchFailed) return null;

  return (
    <div
      role="alert"
      data-testid="account-switch-error-banner"
      className="w-full border-b border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950"
    >
      <div className="mx-auto max-w-3xl px-4 py-3">
        <p className="text-sm leading-snug text-red-800 dark:text-red-200">
          {t("accountSwitchFailed")}
        </p>
      </div>
    </div>
  );
}
