"use client";

/**
 * Route-aware scroll container that sits between the header chrome and the
 * in-flow BottomTabBar (#1801 / #1839 follow-up).
 *
 * On Practice (`/`) the region is `overflow-hidden` so the card layout fills
 * the available height without triggering a body scroll. On every other route
 * it is `overflow-y-auto` so tall pages (Settings, Privacy, Terms, Stats, etc.)
 * can scroll even when they do not use PageShell.
 *
 * On desktop (md+) we revert to `overflow-visible` and let the document scroll
 * normally, so neither branch applies there.
 */

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Practice region overflow: fit, but scrollable below 500 px of height. */
export const SHORT_SCREEN_FIT_CLASS =
  "overflow-hidden [@media(max-height:500px)]:overflow-y-auto";

interface ScrollRegionProps {
  children: ReactNode;
}

export function ScrollRegion({ children }: ScrollRegionProps) {
  const pathname = usePathname();
  // Practice is the only route that must NOT scroll on mobile.
  const fit = pathname === "/";

  return (
    <div
      data-scroll-region
      className={[
        "flex flex-1 flex-col min-h-0",
        // Practice is a fit container, except on very short viewports
        // (landscape phones, ~375 px tall): there the fixed chrome alone is
        // taller than the space, so the card collapsed to 0 px and the grade
        // buttons were clipped with no way to scroll to them.
        fit ? SHORT_SCREEN_FIT_CLASS : "overflow-y-auto",
        "md:overflow-visible",
      ].join(" ")}
    >
      {children}
    </div>
  );
}
