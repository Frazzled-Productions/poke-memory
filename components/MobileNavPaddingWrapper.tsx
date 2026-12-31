"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  loadSettings,
  SETTINGS_SAVED_EVENT,
  type MobileNav,
} from "@/lib/settings/persistence";

/**
 * Wraps page content as the flex-1 height-chain link between the scroll region
 * and the page body, and reserves bottom clearance on mobile for the fixed
 * BottomTabBar (respecting env(safe-area-inset-bottom) via --bottom-nav-height).
 *
 * On Practice (`/`) the wrapper carries `min-h-0` so the fit layout stays
 * locked to one viewport height. On scrollable routes (`pathname !== "/"`) it
 * omits `min-h-0` so the wrapper expands to the full content height and its
 * bottom clearance padding sits below the final element inside the scroll
 * region rather than clipping at the fold.
 *
 * Initialises mobileNav to null so SSR and the first client paint match the
 * default "bottom" mode with zero hydration layout shift, then removes the
 * bottom padding immediately if the user prefers hamburger mode.
 */
export function MobileNavPaddingWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useState<MobileNav | null>(null);

  useEffect(() => {
    setMobileNav(loadSettings().mobileNav);

    function onSaved() {
      setMobileNav(loadSettings().mobileNav);
    }
    window.addEventListener(SETTINGS_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, onSaved);
  }, []);

  const isPractice = pathname === "/";
  const fitClass = isPractice ? "min-h-0" : "";
  const clearanceClass =
    mobileNav === "hamburger" ? "" : "pb-[var(--bottom-nav-height)] md:pb-0";

  return (
    <div
      id="main-content"
      // Skip-link target (components/a11y/SkipLink.tsx). tabIndex -1 lets the
      // in-page jump move focus here without adding a Tab stop.
      tabIndex={-1}
      className={`flex flex-1 flex-col ${fitClass} focus:outline-none ${clearanceClass}`.replace(/\s+/g, " ").trim()}
      data-page-content
    >
      {children}
    </div>
  );
}
