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
 * Syncs the Web Badging API app-icon badge with the number of cards due today.
 *
 * On same-tab `SESSION_CHANGED_EVENT` updates emitted by `saveSession`, the
 * event carries the already-in-memory `SavedSession` and write epoch so this
 * hook computes the count directly without re-reading or re-parsing IndexedDB,
 * and skips the paired synthetic `storage` event for the same epoch.
 *
 * Cross-tab storage events and `SETTINGS_SAVED_EVENT` still trigger a fresh
 * `loadSession()` read.
 *
 * Superuser flags are deliberately not plumbed here: the badge should reflect
 * the user's real card state, not a QA override.
 */
export function usePwaBadge(): void {
  const sessionVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  // Tracks the last write epoch already applied via SESSION_CHANGED_EVENT so
  // the paired synthetic StorageEvent (which bumps sessionVersion) does not
  // fire a duplicate IndexedDB read on every card grade.
  const lastHandledEpochRef = useRef<number>(0);
  const syncRef = useRef<((preloaded?: SavedSession | null) => Promise<void>) | null>(null);
  const mountedVersionRef = useRef<number>(sessionVersion);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("setAppBadge" in navigator)) {
      return;
    }

    let cancelled = false;

    async function applySession(session: SavedSession | null): Promise<void> {
      if (cancelled) return;

      if (session === null || session.cards.length === 0) {
        try {
          await navigator.clearAppBadge();
        } catch {
          // Silently ignore - badge API may not be permitted in this context.
        }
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

      try {
        if (totalCount > 0) {
          await navigator.setAppBadge(totalCount);
        } else {
          await navigator.clearAppBadge();
        }
      } catch {
        // Silently ignore - badge API may not be permitted in this context.
      }
    }

    async function sync(preloaded?: SavedSession | null): Promise<void> {
      const session = preloaded !== undefined ? preloaded : await loadSession();
      await applySession(session);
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

    return () => {
      cancelled = true;
      syncRef.current = null;
      window.removeEventListener(SETTINGS_SAVED_EVENT, onSettingsSaved);
      window.removeEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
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

  // Clear the badge on unmount (e.g. component tree torn down).
  useEffect(() => {
    return () => {
      if (typeof navigator === "undefined" || !("clearAppBadge" in navigator)) {
        return;
      }
      navigator.clearAppBadge().catch(() => {
        // Silently ignore.
      });
    };
  }, []);
}
