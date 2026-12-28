"use client";

import { useEffect, useRef } from "react";
import {
  loadSession,
  STORAGE_KEY as SESSION_STORAGE_KEY,
  SESSION_CHANGED_EVENT,
  type SavedSession,
  type SessionChangedDetail,
} from "@/lib/review/persistence";
import { loadSettings, SETTINGS_SAVED_EVENT } from "@/lib/settings/persistence";
import { todayString } from "@/lib/review/session";
import { useLocalStorageKey } from "@/lib/hooks/useLocalStorageKey";
import { computeQueueCount } from "@/lib/stats/dashboard-snapshot";
import type { AppLocale } from "@/i18n/locales";

/**
 * Prefixes `document.title` with `(N)` when N cards are due, clearing the
 * prefix when no cards are due.
 *
 * On same-tab `SESSION_CHANGED_EVENT` updates emitted by `saveSession`, the
 * event carries the already-in-memory `SavedSession` and write epoch so this
 * hook updates the title directly without re-reading or re-parsing IndexedDB,
 * and skips the paired synthetic `storage` event for the same epoch.
 *
 * Superuser flags are deliberately not plumbed here - the title badge should
 * reflect the user's real card state, consistent with `usePwaBadge`.
 */
export function useDocumentTitleBadge(): void {
  const sessionVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  const lastHandledEpochRef = useRef<number>(0);
  const syncRef = useRef<((preloaded?: SavedSession | null) => Promise<void>) | null>(null);
  const mountedVersionRef = useRef<number>(sessionVersion);

  useEffect(() => {
    if (typeof document === "undefined") return;

    let cancelled = false;
    let currentCount = 0;

    /** Strip any existing `(N)` prefix and return the bare title. */
    function baseTitle(raw: string): string {
      return raw.replace(/^\(\d+\)\s*/, "");
    }

    /** Apply or remove the count prefix on `document.title`. */
    function applyTitle(count: number): void {
      const bare = baseTitle(document.title);
      document.title = count > 0 ? `(${count}) ${bare}` : bare;
    }

    async function sync(preloaded?: SavedSession | null): Promise<void> {
      const session = preloaded !== undefined ? preloaded : await loadSession();
      if (cancelled) return;

      if (session === null || session.cards.length === 0) {
        currentCount = 0;
        applyTitle(0);
        return;
      }

      const settings = loadSettings();
      const tz = settings.timezone ?? "UTC";
      const today = todayString(new Date(), tz);
      const { totalCount } = computeQueueCount(
        session.cards,
        {
          evolutionCardsEnabled: settings.evolutionCardsEnabled,
          reverseEvolutionCardsEnabled: settings.reverseEvolutionCardsEnabled,
          cryCardsEnabled: settings.cryCardsEnabled,
          alternateFormsEnabled: settings.alternateFormsEnabled,
          practiceScope: settings.practiceScope,
        },
        session.limits,
        today,
        (settings.activePokemonNameLocale ?? "en") as AppLocale,
      );

      currentCount = totalCount;
      applyTitle(totalCount);
    }

    syncRef.current = sync;
    void sync();

    function onSettingsSaved() {
      void sync();
    }

    function onSessionChanged(event: Event) {
      const detail = (event as CustomEvent<SessionChangedDetail | undefined>).detail;
      const epoch = detail?.epoch ?? window.__pokeMemorySessionWriteEpoch ?? 0;
      if (epoch > 0) {
        lastHandledEpochRef.current = epoch;
      }
      if (detail?.session !== undefined) {
        void sync(detail.session);
      } else {
        void sync();
      }
    }

    window.addEventListener(SETTINGS_SAVED_EVENT, onSettingsSaved);
    window.addEventListener(SESSION_CHANGED_EVENT, onSessionChanged);

    // Re-apply the prefix when Next.js updates document.title on navigation.
    const titleEl = document.querySelector("title");
    let observer: MutationObserver | null = null;
    if (titleEl) {
      observer = new MutationObserver(() => {
        if (cancelled) return;
        if (currentCount > 0 && !document.title.startsWith(`(${currentCount})`)) {
          applyTitle(currentCount);
        }
      });
      observer.observe(titleEl, { childList: true });
    }

    return () => {
      cancelled = true;
      syncRef.current = null;
      window.removeEventListener(SETTINGS_SAVED_EVENT, onSettingsSaved);
      window.removeEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
      observer?.disconnect();
    };
  }, []);

  // Re-sync on cross-tab StorageEvent (or mocked useLocalStorageKey bumps in tests),
  // skipping same-tab synthetic StorageEvents already handled by SESSION_CHANGED_EVENT.
  useEffect(() => {
    if (sessionVersion === mountedVersionRef.current) return;
    mountedVersionRef.current = sessionVersion;

    const currentEpoch = typeof window !== "undefined" ? (window.__pokeMemorySessionWriteEpoch ?? 0) : 0;
    if (currentEpoch > 0 && currentEpoch === lastHandledEpochRef.current) {
      return;
    }

    if (syncRef.current) {
      void syncRef.current();
    }
  }, [sessionVersion]);

  // Clear the prefix on unmount (e.g. component tree torn down).
  useEffect(() => {
    return () => {
      if (typeof document === "undefined") return;
      document.title = document.title.replace(/^\(\d+\)\s*/, "");
    };
  }, []);
}
