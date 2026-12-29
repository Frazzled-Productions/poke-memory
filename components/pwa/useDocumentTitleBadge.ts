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
 * event carries the already-in-memory `SavedSession` so this hook updates the
 * title directly without re-reading or re-parsing IndexedDB.
 *
 * Paired-event deduplication is strictly one-shot: only when a `storage` event
 * for `SESSION_STORAGE_KEY` fired in the same synchronous tick immediately
 * before `SESSION_CHANGED_EVENT` do we skip that single `sessionVersion`
 * increment. Later storage-only resets and cross-tab refreshes always trigger
 * a fresh `loadSession()`.
 *
 * Superuser flags are deliberately not plumbed here - the title badge should
 * reflect the user's real card state, consistent with `usePwaBadge`.
 */
export function useDocumentTitleBadge(): void {
  const sessionVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  const sawSessionStorageInTickRef = useRef<boolean>(false);
  const skipNextPairedVersionRef = useRef<boolean>(false);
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

    function onStorage(event: StorageEvent) {
      if (event.key !== SESSION_STORAGE_KEY) return;
      skipNextPairedVersionRef.current = false;
      sawSessionStorageInTickRef.current = true;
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
      sawSessionStorageInTickRef.current = false;
      skipNextPairedVersionRef.current = false;
      window.removeEventListener(SETTINGS_SAVED_EVENT, onSettingsSaved);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
      observer?.disconnect();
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

  // Clear the prefix on unmount (e.g. component tree torn down).
  useEffect(() => {
    return () => {
      if (typeof document === "undefined") return;
      document.title = document.title.replace(/^\(\d+\)\s*/, "");
    };
  }, []);
}
