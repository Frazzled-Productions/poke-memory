/**
 * Component tests for MobileNavPaddingWrapper.
 *
 * Covers:
 *   - Renders children.
 *   - Sets the data-page-content attribute.
 *   - Applies the height-chain flex classes (flex, flex-1, flex-col, min-h-0).
 *   - Reserves bottom clearance via --bottom-nav-height in bottom-nav mode
 *     (and clears it on md+ desktop).
 *   - Drops bottom clearance in hamburger mode and responds to SETTINGS_SAVED_EVENT.
 *   - Never applies min-h-dvh or min-h-[100svh] (#1087 regression guard).
 */

import { render, screen, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { MobileNav } from "@/lib/settings/persistence";

const { mockPathname } = vi.hoisted(() => ({ mockPathname: { value: "/" } }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname.value,
}));

const mockLoadSettings = vi.fn(
  (): { mobileNav: MobileNav } => ({
    mobileNav: "bottom",
  }),
);

vi.mock("@/lib/settings/persistence", () => ({
  loadSettings: () => mockLoadSettings(),
  SETTINGS_SAVED_EVENT: "poke-memory:settings-saved",
}));

import { MobileNavPaddingWrapper } from "@/components/MobileNavPaddingWrapper";

beforeEach(() => {
  mockPathname.value = "/";
  mockLoadSettings.mockReturnValue({ mobileNav: "bottom" });
});

describe("MobileNavPaddingWrapper", () => {
  it("renders children passed to it", () => {
    render(
      <MobileNavPaddingWrapper>
        <span data-testid="child">Hello</span>
      </MobileNavPaddingWrapper>,
    );

    expect(screen.getByTestId("child")).toBeInTheDocument();
    expect(screen.getByTestId("child")).toHaveTextContent("Hello");
  });

  it("sets the data-page-content attribute on the wrapper div", () => {
    const { container } = render(
      <MobileNavPaddingWrapper>
        <span>content</span>
      </MobileNavPaddingWrapper>,
    );

    expect(container.querySelector("[data-page-content]")).not.toBeNull();
  });

  it("applies the flex-1 height-chain classes including min-h-0 on Practice", () => {
    mockPathname.value = "/";
    const { container } = render(
      <MobileNavPaddingWrapper>
        <span>content</span>
      </MobileNavPaddingWrapper>,
    );

    const wrapper = container.querySelector("[data-page-content]") as HTMLElement;
    expect(wrapper.className).toContain("flex-1");
    expect(wrapper.className).toContain("flex-col");
    expect(wrapper.className).toContain("min-h-0");
  });

  it("omits min-h-0 on scrollable routes so bottom clearance sits below the final item", () => {
    mockPathname.value = "/settings";
    const { container } = render(
      <MobileNavPaddingWrapper>
        <span>content</span>
      </MobileNavPaddingWrapper>,
    );

    const wrapper = container.querySelector("[data-page-content]") as HTMLElement;
    expect(wrapper.className).toContain("flex-1");
    expect(wrapper.className).toContain("flex-col");
    expect(wrapper.className).not.toContain("min-h-0");
    expect(wrapper.className).toContain("pb-[var(--bottom-nav-height)]");
  });

  it("reserves bottom-nav clearance on mobile in default bottom mode", () => {
    const { container } = render(
      <MobileNavPaddingWrapper>
        <span>content</span>
      </MobileNavPaddingWrapper>,
    );

    const wrapper = container.querySelector("[data-page-content]") as HTMLElement;
    expect(wrapper.className).toContain("pb-[var(--bottom-nav-height)]");
    expect(wrapper.className).toContain("md:pb-0");
  });

  it("removes bottom-nav clearance when mobileNav is hamburger and updates on settings save", async () => {
    const { container } = render(
      <MobileNavPaddingWrapper>
        <span>content</span>
      </MobileNavPaddingWrapper>,
    );
    const wrapper = container.querySelector("[data-page-content]") as HTMLElement;
    expect(wrapper.className).toContain("pb-[var(--bottom-nav-height)]");

    mockLoadSettings.mockReturnValue({ mobileNav: "hamburger" });
    act(() => {
      window.dispatchEvent(new Event("poke-memory:settings-saved"));
    });

    await waitFor(() => {
      expect(wrapper.className).not.toContain("pb-[var(--bottom-nav-height)]");
    });
  });

  it("never applies min-h-dvh or min-h-[100svh] on the wrapper itself (#1087)", () => {
    // min-h-[100svh] belongs on <body> (the #1728 cold-paint anchor), not here.
    // Putting it on the wrapper forced Practice to scroll again (#1087).
    const { container } = render(
      <MobileNavPaddingWrapper>
        <span>content</span>
      </MobileNavPaddingWrapper>,
    );

    const wrapper = container.querySelector("[data-page-content]") as HTMLElement;
    expect(wrapper.className).not.toContain("min-h-dvh");
    expect(wrapper.className).not.toContain("min-h-[100svh]");
  });
});
