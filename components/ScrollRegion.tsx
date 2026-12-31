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

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Practice region overflow: fit, but scrollable below 500 px of height. */
export const SHORT_SCREEN_FIT_CLASS =
  "overflow-hidden [@media(max-height:500px)]:overflow-y-auto";

/** Root font-size threshold (px) above which Practice switches to vertical scroll
 *  so AX5 large-text users never have flashcards or SpritePicker tiles clipped. */
const LARGE_TEXT_ROOT_PX = 22;

interface ScrollRegionProps {
  children: ReactNode;
}

export function ScrollRegion({ children }: ScrollRegionProps) {
  const pathname = usePathname();
  // Practice is the only route that must NOT scroll on standard mobile.
  const fit = pathname === "/";
  const [largeTextScroll, setLargeTextScroll] = useState(false);

  useEffect(() => {
    if (!fit || typeof window === "undefined") {
      setLargeTextScroll(false);
      return;
    }

    function checkRootFont() {
      const rootPx = parseFloat(
        window.getComputedStyle(document.documentElement).fontSize,
      );
      setLargeTextScroll(Number.isFinite(rootPx) && rootPx >= LARGE_TEXT_ROOT_PX);
    }

    checkRootFont();
    window.addEventListener("resize", checkRootFont);

    const observer =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(checkRootFont)
        : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });
    if (document.head) {
      observer?.observe(document.head, { childList: true });
    }

    return () => {
      window.removeEventListener("resize", checkRootFont);
      observer?.disconnect();
    };
  }, [fit]);

  return (
    <div
      data-scroll-region
      data-ax5-scroll={fit && largeTextScroll ? "true" : undefined}
      className={[
        "flex flex-1 flex-col min-h-0",
        // Practice is a fit container, except on very short viewports
        // (landscape phones, ~375 px tall) or AX5 large-text scaling: there
        // the fixed chrome would squeeze the card and clip sprites/controls.
        fit ? SHORT_SCREEN_FIT_CLASS : "overflow-y-auto",
        "md:overflow-visible",
      ].join(" ")}
    >
      {children}
    </div>
  );
}
