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
 * hook computes the count directly without re-reading or re-parsing IndexedDB.
 *
 * Paired-event deduplication is strictly one-shot: `dispatchStorageEvent()`
 * fires a synthetic `storage` event immediately before `SESSION_CHANGED_EVENT`
 * in the same synchronous tick. Only when that paired `storage` event was
 * observed in the same tick do we arm a one-shot skip (consumed on the next
 * `sessionVersion` effect), so later storage-only resets (`clearLocalProgress`,
 * `exitCleanup`) and cross-tab refreshes always trigger a fresh `loadSession()`
 * even though `window.__pokeMemorySessionWriteEpoch` has not changed.
 *
 * Superuser flags are deliberately not plumbed here: the badge should reflect
 * the user's real card state, not a QA override.
 */
export function usePwaBadge(): void {
  const sessionVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  // Set synchronously when a `storage` event for SESSION_STORAGE_KEY fires;
  // paired with the immediately following SESSION_CHANGED_EVENT in the same tick.
  const sawSessionStorageInTickRef = useRef<boolean>(false);
  // One-shot skip token: true ONLY for the single `sessionVersion` increment
  // triggered by the paired synthetic `storage` event of a same-tab save.
  const skipNextPairedVersionRef = useRef<boolean>(false);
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

    function onStorage(event: StorageEvent) {
      if (event.key !== SESSION_STORAGE_KEY) return;
      // Clear any armed one-shot skip so a same-batch storage-only reset after
      // saveSession is never suppressed.
      skipNextPairedVersionRef.current = false;
      sawSessionStorageInTickRef.current = true;
      // Clear at microtask boundary so an unpaired storage-only event (reset
      // or cross-tab update) can never be misclassified as paired with a later
      // SESSION_CHANGED_EVENT.
      queueMicrotask(() => {
        sawSessionStorageInTickRef.current = false;
      });
    }

    function onSessionChanged(event: Event) {
      const detail = (event as CustomEvent<SessionChangedDetail | undefined>).detail;
      if (sawSessionStorageInTickRef.current) {
        sawSessionStorageInTickRef.current = false;
        skipNextPairedVersionRef.current = true;
      }
      if (detail?.session !== undefined) {
        void sync(detail.session);
      } else {
        void sync();
      }
    }

    window.addEventListener(SETTINGS_SAVED_EVENT, onSettingsSaved);
    window.addEventListener("storage", onStorage);
    window.addEventListener(SESSION_CHANGED_EVENT, onSessionChanged);

    return () => {
      cancelled = true;
      syncRef.current = null;
      sawSessionStorageInTickRef.current = false;
      skipNextPairedVersionRef.current = false;
      window.removeEventListener(SETTINGS_SAVED_EVENT, onSettingsSaved);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
    };
  }, []);

  // Re-sync on cross-tab StorageEvent, storage-only resets, or mocked
  // useLocalStorageKey bumps in tests; skip ONLY the one paired synthetic
  // StorageEvent already handled by SESSION_CHANGED_EVENT in the same tick.
  useEffect(() => {
    if (sessionVersion === mountedVersionRef.current) return;
    mountedVersionRef.current = sessionVersion;

    if (skipNextPairedVersionRef.current) {
      skipNextPairedVersionRef.current = false;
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
