"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  SETTINGS_SAVED_EVENT,
  loadSettings,
  saveSettings,
} from "@/lib/settings/persistence";
import { useInstallPrompt } from "@/lib/pwa/useInstallPrompt";
import { FloatingOverlay } from "@/components/ui/FloatingOverlay";

const VISIT_SESSION_KEY = "poke-memory:visit-counted:v1";
const VISIT_THRESHOLD = 3;

export function PwaInstallNudge() {
  const t = useTranslations("onboarding.pwaInstallNudge");
  const installState = useInstallPrompt();
  // `dismissed` stays null until the first read so the nudge never flashes
  // before localStorage is known.
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [visitCount, setVisitCount] = useState(0);

  // A single effect increments the per-session visit count and then reads
  // both pieces of state, so `dismissed` and `visitCount` always land in the
  // same commit - no intermediate render where one is stale.
  useEffect(() => {
    if (!sessionStorage.getItem(VISIT_SESSION_KEY)) {
      sessionStorage.setItem(VISIT_SESSION_KEY, "1");
      const settings = loadSettings();
      saveSettings({
        ...settings,
        appVisitCount: (settings.appVisitCount ?? 0) + 1,
      });
    }
    function sync() {
      const settings = loadSettings();
      setDismissed(settings.onboarding?.installNudgeDismissed ?? false);
      setVisitCount(settings.appVisitCount ?? 0);
    }
    sync();
    window.addEventListener(SETTINGS_SAVED_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, sync);
  }, []);

  function handleDismiss() {
    const settings = loadSettings();
    const next = {
      ...settings,
      onboarding: { ...settings.onboarding, installNudgeDismissed: true },
    };
    saveSettings(next);
    setDismissed(true);
  }

  async function handleInstall() {
    if (installState.platform !== "android") return;
    try {
      const { outcome } = await installState.prompt();
      if (outcome === "accepted") {
        handleDismiss();
      }
    } catch {
      // prompt() rejects if the deferred event was already consumed; leave
      // the nudge in place so the user can retry.
    }
  }

  if (
    dismissed !== false ||
    visitCount < VISIT_THRESHOLD ||
    installState.platform === "already-installed" ||
    installState.platform === "unsupported"
  ) {
    return null;
  }

  return (
    <FloatingOverlay position="bottom">
      <div
        role="note"
        aria-label={t("ariaLabel")}
        className="pointer-events-auto motion-safe:animate-toast-in relative w-full max-w-md rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
      >
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t("dismissAriaLabel")}
          className="group absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-lg focus-visible:outline-none"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors group-hover:bg-zinc-200 group-hover:text-zinc-700 group-focus-visible:ring-2 group-focus-visible:ring-foreground dark:text-zinc-400 dark:group-hover:bg-zinc-800 dark:group-hover:text-zinc-200"
          >
            ×
          </span>
        </button>
        <div className="pr-9">
          <p className="text-sm font-semibold text-foreground">
            {t("heading")}
          </p>
          {installState.platform === "android" ? (
            <>
              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                {t("androidBody")}
              </p>
              <button
                type="button"
                onClick={handleInstall}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2"
              >
                {t("installButton")}
              </button>
            </>
          ) : (
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              {t("iosBodyShare")}{" "}
              <strong>{t("iosBodyShareAction")}</strong>{" "}
              {t("iosBodyThen")}{" "}
              <strong>{t("iosBodyAddAction")}</strong>{" "}
              {t("iosBodySuffix")}
            </p>
          )}
        </div>
      </div>
    </FloatingOverlay>
  );
}
