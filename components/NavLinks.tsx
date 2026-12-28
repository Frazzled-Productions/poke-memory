"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthButton } from "@/components/auth/AuthButton";
import { usePastureMasteryState } from "@/lib/pasture/usePastureMasteryState";
import { WhatsNewIndicator } from "@/components/whats-new/WhatsNewIndicator";

// NAV_LINKS_HREFS is kept module-level (href is not locale-dependent).
// Labels are derived inside the component so `t()` is available.
const NAV_LINKS_HREFS = [
  { href: "/", key: "practice" },
  { href: "/stats", key: "stats" },
  { href: "/journey", key: "journey" },
  { href: "/pokedex", key: "pokedex" },
  { href: "/settings", key: "settings" },
] as const;

const LINK_BASE =
  "rounded px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-fg-on-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-theme-primary [@media(hover:hover)]:hover:bg-white/20";

export function NavLinks() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const { showPasture } = usePastureMasteryState();
  const pastureActive = pathname.startsWith("/pasture");

  return (
    <>
      <ul className="flex items-center gap-1" role="list">
        {NAV_LINKS_HREFS.map(({ href, key }) => {
          const isActive = pathname === href || (href !== "/" && pathname.startsWith(href + "/"));
          return (
            <li key={href}>
              <Link
                href={href}
                prefetch={false}
                aria-current={isActive ? "page" : undefined}
                className={[
                  LINK_BASE,
                  isActive
                    ? "bg-theme-fg-on-primary text-theme-primary"
                    : "text-theme-fg-on-primary underline-offset-4 [@media(hover:hover)]:hover:underline",
                ].join(" ")}
              >
                {t(key)}
              </Link>
            </li>
          );
        })}
        {showPasture && (
          <li>
            <Link
              href="/pasture"
              prefetch={false}
              aria-current={pastureActive ? "page" : undefined}
              className={[
                LINK_BASE,
                pastureActive
                  ? "bg-theme-fg-on-primary text-theme-primary"
                  : "text-theme-fg-on-primary underline-offset-4 [@media(hover:hover)]:hover:underline",
              ].join(" ")}
            >
              {t("pasture")}
            </Link>
          </li>
        )}
      </ul>
      <WhatsNewIndicator />
      <span className="inline-flex min-h-8 items-center">
        <AuthButton />
      </span>
    </>
  );
}

export function NavLinksFallback() {
  const t = useTranslations("nav");
  return (
    <ul className="flex items-center gap-1" role="list">
      {NAV_LINKS_HREFS.map(({ href, key }) => (
        <li key={href}>
          <Link
            href={href}
            prefetch={false}
            className={`${LINK_BASE} text-theme-fg-on-primary underline-offset-4 [@media(hover:hover)]:hover:underline`}
          >
            {t(key)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
