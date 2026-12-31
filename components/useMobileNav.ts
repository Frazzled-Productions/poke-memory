"use client";

import { useEffect, useState } from "react";
import {
  loadSettings,
  SETTINGS_SAVED_EVENT,
  type MobileNav,
} from "@/lib/settings/persistence";

/**
 * Tracks the persisted `mobileNav` setting across the mobile shell.
 *
 * Initialises to `null` so SSR and the first client paint match without a
 * hydration mismatch, then applies the persisted setting after mount and stays
 * in sync whenever settings are saved.
 */
export function useMobileNav(): MobileNav | null {
  const [mobileNav, setMobileNav] = useState<MobileNav | null>(null);

  useEffect(() => {
    setMobileNav(loadSettings().mobileNav);

    function onSaved() {
      setMobileNav(loadSettings().mobileNav);
    }
    window.addEventListener(SETTINGS_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, onSaved);
  }, []);

  return mobileNav;
}
