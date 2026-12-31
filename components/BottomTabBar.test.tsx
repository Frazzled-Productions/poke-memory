/**
 * Component tests for BottomTabBar (issue #852, #1369 i18n wiring, #1516 hook
 * extraction).
 *
 * Covers:
 *   - Static tab list includes the Journey entry.
 *   - Active tab carries aria-current="page".
 *   - Pasture tab appears when usePastureMasteryState returns showPasture=true.
 *   - Pasture tab hidden when showPasture=false (default).
 *   - The bar is hidden in hamburger mode.
 *   - Japanese locale renders the correct translated label (練習 for Practice).
 *   - BottomTabBarFallback renders translated tab labels (en + ja).
 *
 * Mastery derivation logic (SETTINGS_SAVED_EVENT, KEY_HAS_MASTERED fast path,
 * epoch catch-up) is tested in
 * components/usePastureMasteryState.test.tsx (#1516).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderWithIntl, renderJa } from "@/components/test-utils/renderWithIntl";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

const { mockPathname } = vi.hoisted(() => ({ mockPathname: { value: "/" } }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname.value,
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
    prefetch,
    "aria-current": ariaCurrent,
    "aria-label": ariaLabel,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
    prefetch?: boolean;
    "aria-current"?: React.AriaAttributes["aria-current"];
    "aria-label"?: string;
  }) => (
    <a href={href} className={className} aria-current={ariaCurrent} aria-label={ariaLabel} data-prefetch={String(prefetch)}>
      {children}
    </a>
  ),
}));

const mockUsePastureMasteryState = vi.fn(() => ({ showPasture: false }));
vi.mock("@/lib/pasture/usePastureMasteryState", () => ({
  usePastureMasteryState: () => mockUsePastureMasteryState(),
}));

import type { MobileNav } from "@/lib/settings/persistence";

const mockLoadSettings = vi.fn(
  (): { mobileNav: MobileNav } => ({
    mobileNav: "bottom",
  }),
);
vi.mock("@/lib/settings/persistence", () => ({
  loadSettings: () => mockLoadSettings(),
  SETTINGS_SAVED_EVENT: "poke-memory:settings-saved",
}));

// Mock useStreakNavState so the Stats tab aria-label stays plain in these
// tests (streak data defaulting to null = no aria-label override applied).
vi.mock("@/lib/streak/useStreakNavState", () => ({
  useStreakNavState: () => ({ streak: null, tokenBalance: null, daysToNextMilestone: null }),
}));

// ---------------------------------------------------------------------------

import { BottomTabBar, BottomTabBarFallback } from "@/components/BottomTabBar";

// ---------------------------------------------------------------------------

beforeEach(() => {
  mockPathname.value = "/";
  mockUsePastureMasteryState.mockReturnValue({ showPasture: false });
  mockLoadSettings.mockReturnValue({ mobileNav: "bottom" });
});

describe("BottomTabBar", () => {
  it("renders the Journey tab link", async () => {
    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Journey" })).toBeInTheDocument();
    });
  });

  it("includes all core tabs: Practice, Stats, Journey, Pokédex, Settings", async () => {
    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Practice" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Stats" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Journey" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Pokédex" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    });
  });

  it("marks the active tab with aria-current='page'", async () => {
    mockPathname.value = "/journey";

    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      const journeyLink = screen.getByRole("link", { name: "Journey" });
      expect(journeyLink).toHaveAttribute("aria-current", "page");
    });

    const practiceLink = screen.getByRole("link", { name: "Practice" });
    expect(practiceLink).not.toHaveAttribute("aria-current");
  });

  it("marks /stats as current when pathname is /stats", async () => {
    mockPathname.value = "/stats";

    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Stats" }),
      ).toHaveAttribute("aria-current", "page");
    });
  });

  it("hides Pasture tab when hasMastered=false and pretendAllMastered=false", async () => {
    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Practice" })).toBeInTheDocument();
    });

    expect(screen.queryByRole("link", { name: "Pasture" })).toBeNull();
  });

  it("shows Pasture tab when usePastureMasteryState returns showPasture=true", async () => {
    mockUsePastureMasteryState.mockReturnValue({ showPasture: true });

    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Pasture" })).toBeInTheDocument();
    });
  });

  it("renders nothing when mobileNav is 'hamburger'", async () => {
    mockLoadSettings.mockReturnValue({
      mobileNav: "hamburger" as MobileNav,
    });

    const { container } = renderWithIntl(<BottomTabBar />);

    // Allow time for the effect to read the setting
    await waitFor(() => {
      // The specific nav landmark should not exist (mobileNav is hamburger so inner renders null)
      expect(container.querySelector('[aria-label="Mobile tab navigation"]')).toBeNull();
    });
  });

  it("renders fixed to the viewport bottom with safe-area padding", async () => {
    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      const nav = document.querySelector('nav[aria-label="Mobile tab navigation"]');
      expect(nav).not.toBeNull();
      expect(nav!.className).toContain("fixed");
      expect(nav!.className).toContain("inset-x-0");
      expect(nav!.className).toContain("bottom-0");
      expect(nav!.className).toContain("z-30");
    });

    const practiceLink = screen.getByRole("link", { name: "Practice" });
    expect(practiceLink.className).toContain("pb-[max(12px,env(safe-area-inset-bottom,0px))]");
    expect(practiceLink.className).toContain("min-h-[44px]");
  });

  it("sets --bottom-nav-height to 0px in hamburger mode and restores it on unmount", async () => {
    mockLoadSettings.mockReturnValue({
      mobileNav: "hamburger" as MobileNav,
    });

    const { unmount } = renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      expect(
        document.documentElement.style.getPropertyValue("--bottom-nav-height"),
      ).toBe("0px");
    });

    unmount();
    expect(
      document.documentElement.style.getPropertyValue("--bottom-nav-height"),
    ).toBe("");
  });

  it("syncs --bottom-nav-height from the rendered nav height via ResizeObserver", async () => {
    const originalRO = globalThis.ResizeObserver;
    const observerState: { cb: ResizeObserverCallback | null } = { cb: null };
    const disconnect = vi.fn();
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) {
        observerState.cb = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {
        disconnect();
      }
    };

    try {
      const { unmount } = renderWithIntl(<BottomTabBar />);
      const nav = await waitFor(() => {
        const el = document.querySelector('nav[aria-label="Mobile tab navigation"]');
        expect(el).not.toBeNull();
        return el as HTMLElement;
      });

      vi.spyOn(nav, "getBoundingClientRect").mockReturnValue({
        x: 0,
        y: 600,
        width: 390,
        height: 67.4,
        top: 600,
        right: 390,
        bottom: 667.4,
        left: 0,
        toJSON: () => ({}),
      });
      observerState.cb?.([], {} as ResizeObserver);

      expect(
        document.documentElement.style.getPropertyValue("--bottom-nav-height"),
      ).toBe("68px");

      unmount();
      expect(disconnect).toHaveBeenCalled();
      expect(
        document.documentElement.style.getPropertyValue("--bottom-nav-height"),
      ).toBe("");
    } finally {
      globalThis.ResizeObserver = originalRO;
    }
  });

  it("disables speculative route prefetch on all tab links", async () => {
    renderWithIntl(<BottomTabBar />);

    await waitFor(() => {
      const links = screen.getAllByRole("link");
      expect(links.length).toBeGreaterThanOrEqual(5);
      for (const link of links) {
        expect(link).toHaveAttribute("data-prefetch", "false");
      }
    });
  });
});

describe("BottomTabBar - Japanese locale", () => {
  it("renders the Practice tab label in Japanese (練習)", async () => {
    renderJa(<BottomTabBar />);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "練習" })).toBeInTheDocument();
    });
  });
});

describe("BottomTabBarFallback", () => {
  it("renders fixed at the viewport bottom matching BottomTabBarInner positioning", () => {
    // Fallback and inner must stay in sync so there is no hydration layout shift.
    const { container } = renderWithIntl(<BottomTabBarFallback />);
    const fallback = container.firstChild as HTMLElement;
    expect(fallback).not.toBeNull();
    expect(fallback.className).toContain("fixed");
    expect(fallback.className).toContain("inset-x-0");
    expect(fallback.className).toContain("bottom-0");
    expect(fallback.className).toContain("z-30");
  });

  it("renders translated tab labels for all static tabs (English)", async () => {
    renderWithIntl(<BottomTabBarFallback />);

    // The fallback renders all STATIC_TAB_DEFS labels via t(key).
    // It is aria-hidden so we query by text content directly.
    await waitFor(() => {
      expect(screen.getByText("Practice")).toBeInTheDocument();
      expect(screen.getByText("Stats")).toBeInTheDocument();
      expect(screen.getByText("Journey")).toBeInTheDocument();
      expect(screen.getByText("Pokédex")).toBeInTheDocument();
      expect(screen.getByText("Settings")).toBeInTheDocument();
    });
  });

  it("renders translated tab labels in Japanese locale (練習, 図鑑)", async () => {
    renderJa(<BottomTabBarFallback />);

    await waitFor(() => {
      expect(screen.getByText("練習")).toBeInTheDocument();
      expect(screen.getByText("図鑑")).toBeInTheDocument();
    });
  });
});

describe("BottomTabBar - contrast and active state", () => {
  it("marks the active tab with an icon pill and leaves inactive tabs unfaded", async () => {
    mockPathname.value = "/stats";
    renderWithIntl(<BottomTabBar />);
    const active = await screen.findByRole("link", { name: "Stats" });
    const inactive = screen.getByRole("link", { name: "Practice" });
    expect(active.firstElementChild?.className).toContain("bg-theme-fg-on-primary/15");
    expect(active.className).toContain("font-bold");
    expect(inactive.className).not.toMatch(/opacity-/);
    expect(inactive.className).toContain("text-[11px]");
    expect(inactive.className).toContain(
      "focus-visible:ring-[var(--theme-fg-on-primary)]",
    );
  });
});
