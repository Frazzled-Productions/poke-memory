"use client";

import { useEffect, useRef, useState } from "react";
import { filterMastered } from "@/lib/pasture/arrivals";
import { loadSession, STORAGE_KEY as SESSION_STORAGE_KEY } from "@/lib/review/persistence";
import { useLocalStorageKey } from "@/lib/hooks/useLocalStorageKey";
import { useSuperuser } from "@/lib/superuser/SuperuserContext";
import { SETTINGS_SAVED_EVENT } from "@/lib/settings/persistence";
import { KEY_HAS_MASTERED } from "@/lib/storage/keys";
import { readLocalStorage } from "@/lib/storage/readLocalStorage";

/**
 * Derives whether the user has at least one mastered species, which controls
 * the visibility of the Pasture link/tab across all three nav surfaces
 * (NavLinks, NavDrawer, BottomTabBar).
 *
 * Behaviour:
 * - Fast path: reads the lightweight `KEY_HAS_MASTERED` localStorage flag.
 *   Both `"true"` and `"false"` short-circuit the full IDB load so users who
 *   have not yet mastered their first Pokémon do not re-parse the full session
 *   from IndexedDB on every card grade. When a card crosses mastery,
 *   ReviewSession writes `"true"` and dispatches a storage event for
 *   `KEY_HAS_MASTERED`; `SETTINGS_SAVED_EVENT` bypasses `"false"` once to
 *   re-check against updated settings.
 * - Full path: loads the session from IDB and calls `filterMastered` when the
 *   flag is absent (first load, after a reset/sync pull, or on settings change),
 *   caching `"false"` once a non-null session is confirmed to have no mastered
 *   species.
 * - Superuser: when `flags.pretendAllMastered` is on, `showPasture` is forced
 *   `true` regardless of actual mastery data.
 */
export function usePastureMasteryState(): { showPasture: boolean } {
  const [hasMastered, setHasMastered] = useState(false);
  const sessionVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const hasMasteredVersion = useLocalStorageKey(KEY_HAS_MASTERED);
  const { flags } = useSuperuser();

  const epochAtLastAttach = useRef<number>(0);
  const prevSettingsVersionRef = useRef<number>(0);

  useEffect(() => {
    function onSaved() {
      setSettingsVersion((v) => v + 1);
    }
    window.addEventListener(SETTINGS_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, onSaved);
  }, []);

  useEffect(() => {
    const settingsChanged = settingsVersion !== prevSettingsVersionRef.current;
    prevSettingsVersionRef.current = settingsVersion;

    async function load() {
      const cachedFlag = readLocalStorage<string | null>(
        KEY_HAS_MASTERED,
        (raw) => raw,
        null,
      );
      if (cachedFlag === "true") {
        setHasMastered(true);
        return;
      }
      if (cachedFlag === "false" && !settingsChanged) {
        setHasMastered(false);
        return;
      }
      // Flag absent (or settings changed) - do the full check.
      const session = await loadSession();
      const result =
        session !== null &&
        filterMastered(session.cards, false).length > 0;
      setHasMastered(result);
      // Cache `"false"` once we have confirmed a real session has no mastered
      // species so subsequent per-grade session writes skip IDB parsing until
      // ReviewSession flips KEY_HAS_MASTERED to `"true"` on first mastery.
      if (session !== null) {
        try {
          window.localStorage?.setItem(KEY_HAS_MASTERED, result ? "true" : "false");
        } catch {
          // Ignore quota or unavailable localStorage errors.
        }
      }
    }
    void load();

    const epochNow = window.__pokeMemorySessionWriteEpoch ?? 0;
    if (epochNow !== epochAtLastAttach.current) {
      epochAtLastAttach.current = epochNow;
      requestAnimationFrame(() => { void load(); });
    }
  }, [sessionVersion, settingsVersion, hasMasteredVersion]);

  return { showPasture: hasMastered || flags.pretendAllMastered };
}
