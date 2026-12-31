"use client";

import { Suspense } from "react";
import { NavDrawer, NavDrawerFallback } from "@/components/NavDrawer";
import { AuthButton } from "@/components/auth/AuthButton";
import { WhatsNewIndicator } from "@/components/whats-new/WhatsNewIndicator";
import { useMobileNav } from "@/components/useMobileNav";

/**
 * Mobile header slot - rendered below the `md` breakpoint only.
 *
 * Reads `mobileNav` from the user's settings and shows either:
 * - `'hamburger'` - the existing NavDrawer trigger + slide-in panel.
 * - `'bottom'` - only the What's New indicator and the auth button
 *   (navigation is handled by the fixed bottom tab bar in this mode).
 *
 * Re-renders whenever the user saves a new `mobileNav` value on the Settings
 * page, so the switch takes effect without a full reload.
 */
export function MobileNavSlot() {
  const mobileNav = useMobileNav();

  if (mobileNav === "hamburger") {
    return (
      <Suspense fallback={<NavDrawerFallback />}>
        <NavDrawer />
      </Suspense>
    );
  }

  // bottom tab bar mode - show only auth + What's New in the header.
  // Reserve min-h-[44px] (matching AuthButton's 44px touch target) so
  // AuthButton resolving after hydration never changes the 56px header height.
  return (
    <div className="flex min-h-[44px] items-center gap-2 md:hidden">
      <Suspense fallback={null}>
        <WhatsNewIndicator />
      </Suspense>
      <AuthButton />
    </div>
  );
}
