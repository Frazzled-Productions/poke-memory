"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { usePastureMasteryState } from "@/lib/pasture/usePastureMasteryState";
import { loadSettings, SETTINGS_SAVED_EVENT } from "@/lib/settings/persistence";

// ─── SVG icons ──────────────────────────────────────────────────────────────

function PracticeIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Pokéball silhouette - simplified as a card/book icon */}
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

function StatsIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function PokedexIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function PastureIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}

function SettingsIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function JourneyIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Trophy / award cup shape */}
      <path d="M6 9H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" />
      <path d="M18 9h3a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-3" />
      <path d="M6 4h12v7a6 6 0 0 1-12 0V4z" />
      <path d="M12 17v4" />
      <path d="M8 21h8" />
    </svg>
  );
}

// ─── Static tab definitions ───────────────────────────────────────────────
// Hrefs and icon mappings are locale-independent and live at module level.
// Labels are derived inside each component via t() so the catalogue key is
// the source of truth rather than a hardcoded English string.

const STATIC_TAB_DEFS = [
  { href: "/", key: "practice", Icon: PracticeIcon },
  { href: "/stats", key: "stats", Icon: StatsIcon },
  { href: "/journey", key: "journey", Icon: JourneyIcon },
  { href: "/pokedex", key: "pokedex", Icon: PokedexIcon },
  { href: "/settings", key: "settings", Icon: SettingsIcon },
] as const;

const ICON_PILL =
  "flex h-[28px] w-[44px] max-w-full items-center justify-center rounded-full";

const BAR_CLASS =
  "fixed inset-x-0 bottom-0 z-30 border-t border-theme-secondary bg-theme-primary [transform:translateZ(0)] md:hidden";

const TAB_ITEM_BASE = [
  "group",
  // Safe-area-aware bottom padding so the interactive area extends into the
  // iOS home-indicator strip with no dead tap zone below the icons.
  // min-h-[44px] keeps the Apple HIG 44pt minimum above the safe-area inset.
  "flex w-full min-h-[44px] flex-col items-center justify-center gap-[2px] px-0.5 pt-[8px] text-theme-fg-on-primary",
  "pb-[max(12px,env(safe-area-inset-bottom,0px))]",
  // No opacity on inactive tabs: white on the brand red is only 4.81:1, so any
  // fade drops the label below AA. The pill and the heavier label mark the
  // active tab instead.
  "text-[11px] leading-[1.2] transition-colors",
].join(" ");

// ─── Inner component (requires client hooks) ─────────────────────────────

function BottomTabBarInner() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const { showPasture } = usePastureMasteryState();
  // Track mobileNav setting so the bar disappears immediately when the user
  // switches to hamburger mode on the Settings page.
  //
  // Initialise to null so the first client render matches the server render
  // (both produce the "bottom" layout), avoiding a React hydration mismatch
  // for users whose persisted setting is "hamburger". The real value is applied
  // in useEffect after mount.
  const [mobileNav, setMobileNav] = useState<"bottom" | "hamburger" | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    // Apply the persisted value now that we are safely past hydration.
    setMobileNav(loadSettings().mobileNav);

    function onSaved() {
      setMobileNav(loadSettings().mobileNav);
    }
    window.addEventListener(SETTINGS_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, onSaved);
  }, []);

  // Keep --bottom-nav-height in step with the rendered bar height so content
  // clearance and floating bottom toasts stay exact across safe-area insets
  // and text-size changes, and collapse to 0px in hamburger mode.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (mobileNav === "hamburger") {
      root.style.setProperty("--bottom-nav-height", "0px");
      return () => {
        root.style.removeProperty("--bottom-nav-height");
      };
    }

    const nav = navRef.current;
    if (!nav) return;

    function syncHeight() {
      const h = nav?.getBoundingClientRect().height ?? 0;
      if (h > 0) {
        root.style.setProperty("--bottom-nav-height", `${Math.ceil(h)}px`);
      }
    }

    syncHeight();
    if (typeof ResizeObserver === "undefined") {
      return () => {
        root.style.removeProperty("--bottom-nav-height");
      };
    }
    const observer = new ResizeObserver(syncHeight);
    observer.observe(nav);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--bottom-nav-height");
    };
  }, [mobileNav, showPasture]);

  // Hidden in hamburger mode - the NavDrawer handles navigation instead.
  // While mobileNav is null (pre-mount), render the bottom bar to match the
  // server render and avoid a hydration mismatch.
  if (mobileNav === "hamburger") return null;

  // Build the tab list, inserting Pasture before Settings when visible.
  const tabs: Array<{
    href: string;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [];

  for (const tab of STATIC_TAB_DEFS) {
    if (tab.href === "/settings" && showPasture) {
      tabs.push({ href: "/pasture", label: t("pasture"), Icon: PastureIcon });
    }
    tabs.push({ href: tab.href, label: t(tab.key), Icon: tab.Icon });
  }

  return (
    <nav
      ref={navRef}
      aria-label={t("mobileTabAriaLabel")}
      className={BAR_CLASS}
    >
      <ul
        role="list"
        className="mx-auto flex max-w-5xl items-stretch justify-around"
      >
        {tabs.map(({ href, label, Icon }) => {
          const isActive =
            pathname === href ||
            (href !== "/" && pathname.startsWith(href + "/"));
          return (
            <li key={href} className="min-w-0 flex-1">
              <Link
                href={href}
                prefetch={false}
                aria-current={isActive ? "page" : undefined}
                className={[
                  TAB_ITEM_BASE,
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-fg-on-primary)] focus-visible:ring-inset",
                  isActive ? "font-bold" : "font-medium",
                ].join(" ")}
              >
                {/* The tint sits behind the icon only, so the label keeps the
                    full contrast of the bar. */}
                <span
                  className={`${ICON_PILL} ${isActive ? "bg-theme-fg-on-primary/15" : "[@media(hover:hover)]:group-hover:bg-theme-fg-on-primary/10"}`}
                >
                  <Icon />
                </span>
                <span className="max-w-full truncate">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Static fallback rendered while the client bundle is loading. Shows
 * the same tab positions so the layout does not shift during hydration.
 * Uses a plain `<div>` with `aria-hidden` rather than a `<nav>` because a
 * hidden landmark is semantically odd - assistive technology should not
 * discover a nav that provides no interactive content.
 *
 * Exported for direct unit testing (coverage of the fallback render path).
 */
export function BottomTabBarFallback() {
  const t = useTranslations("nav");
  return (
    <div
      aria-hidden="true"
      className={BAR_CLASS}
    >
      <ul
        role="list"
        className="mx-auto flex max-w-5xl items-stretch justify-around"
      >
        {STATIC_TAB_DEFS.map(({ href, key, Icon }) => (
          <li key={href} className="min-w-0 flex-1">
            <span
              className={`${TAB_ITEM_BASE} font-medium`}
            >
              <span className={ICON_PILL}>
                <Icon />
              </span>
              <span className="max-w-full truncate">{t(key)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Fixed bottom tab bar - visible only on mobile (below the `md` breakpoint).
 *
 * Tabs: Practice / Stats / Pokédex / [Pasture when mastered] / Settings.
 * Active tab is indicated with `aria-current="page"`, an icon pill and a bold label.
 * Respects iOS safe-area-inset-bottom so the bar clears the home indicator.
 */
export function BottomTabBar() {
  return (
    <Suspense fallback={<BottomTabBarFallback />}>
      <BottomTabBarInner />
    </Suspense>
  );
}
