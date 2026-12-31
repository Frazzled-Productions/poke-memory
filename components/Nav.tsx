import { Suspense } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { NavLinks, NavLinksFallback } from "./NavLinks";
import { FavouriteMascot } from "./theme/FavouriteMascot";
import { MobileNavSlot } from "@/components/MobileNavSlot";

export async function Nav() {
  const t = await getTranslations("nav");
  return (
    <header className="border-b border-theme-secondary bg-theme-primary pt-[env(safe-area-inset-top)]">
      <nav
        className="mx-auto flex min-h-[56px] max-w-5xl items-center justify-between gap-2 px-4 py-[6px]"
        aria-label={t("ariaLabel")}
      >
        {/* Brand - always visible */}
        <Link
          href="/"
          prefetch={false}
          className="flex min-h-[44px] items-center gap-2 whitespace-nowrap text-[clamp(14px,4.2vw,18px)] font-bold tracking-tight text-theme-fg-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-fg-on-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-theme-primary rounded"
          data-superuser-tap="true"
        >
          <span aria-hidden="true">
            <FavouriteMascot />
          </span>
          {t("brand")}
        </Link>

        {/* Desktop horizontal link row - hidden below md */}
        <div className="hidden md:flex md:items-center md:gap-1">
          <Suspense fallback={<NavLinksFallback />}>
            <NavLinks />
          </Suspense>
        </div>

        {/* Mobile slot - hamburger or auth cluster depending on mobileNav setting */}
        <MobileNavSlot />
      </nav>
    </header>
  );
}
