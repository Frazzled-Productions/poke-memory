"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const FLOATING_TOP_STACK_ID = "floating-top-stack";
export const FLOATING_BOTTOM_STACK_ID = "floating-bottom-stack";

/**
 * Classes for the top floating notice stack mounted once in `app/layout.tsx`.
 * `pointer-events-none` keeps the page behind it interactive; each notice card
 * opts back in with `pointer-events-auto`.
 *
 * Placement & stacking:
 * - On mobile (`< md`), anchored below the Nav + StatusChips/LanguageSwitcher +
 *   ScopeControl header chrome (`11.25rem` / `180px` + top safe-area inset) and
 *   layered at `z-[25]` so open dropdowns (`ScopeControl` `z-30`,
 *   `LanguageSwitcher` `z-50`) and `BottomTabBar` (`z-30`) always stay clickable
 *   and never have pointer events intercepted by an active nudge or banner.
 * - On desktop (`md+`), docked cleanly to the top-right edge below the top bar
 *   so centred header controls and cards remain unobstructed.
 */
export const FLOATING_TOP_STACK_CLASS =
  "pointer-events-none fixed inset-x-0 top-[calc(11.25rem+env(safe-area-inset-top,0px))] z-[25] flex max-h-[40dvh] flex-col items-center gap-2 overflow-y-auto overscroll-contain px-4 [@media(max-height:500px)]:top-[calc(3.75rem+env(safe-area-inset-top,0px))] md:left-auto md:right-4 md:top-[calc(4.25rem+env(safe-area-inset-top,0px))] md:w-full md:max-w-md md:items-end md:px-0";

/**
 * Classes for the bottom floating toast stack mounted once in `app/layout.tsx`.
 * Clears the fixed mobile `BottomTabBar` via `--bottom-nav-height` (which
 * includes `env(safe-area-inset-bottom)` and collapses to `0px` in hamburger
 * mode) and sits 1rem above the viewport bottom on desktop (`md+`).
 */
export const FLOATING_BOTTOM_STACK_CLASS =
  "pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-nav-height)+0.75rem)] z-50 flex flex-col-reverse items-center gap-2 px-4 md:bottom-4";

type Position = "top" | "bottom";

type Props = {
  position: Position;
  children: ReactNode;
};

/**
 * Renders transient notices, banners, nudges, and toasts in a non-squashing
 * floating overlay layer so they never shift or compress page content.
 *
 * When mounted inside `RootLayout`, children portal into the shared top or
 * bottom flex stack so simultaneous notices stack cleanly with a gap instead
 * of overlapping one another. When rendered outside `RootLayout` (e.g. in
 * isolated component tests or before hydration), falls back to an in-place
 * `fixed` container with identical positioning classes.
 */
export function FloatingOverlay({ position, children }: Props) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const stackId =
    position === "top" ? FLOATING_TOP_STACK_ID : FLOATING_BOTTOM_STACK_ID;

  useEffect(() => {
    setTarget(document.getElementById(stackId));
  }, [stackId]);

  if (target) {
    return createPortal(children, target);
  }

  return (
    <div
      data-floating-overlay={position}
      className={
        position === "top"
          ? FLOATING_TOP_STACK_CLASS
          : FLOATING_BOTTOM_STACK_CLASS
      }
    >
      {children}
    </div>
  );
}
