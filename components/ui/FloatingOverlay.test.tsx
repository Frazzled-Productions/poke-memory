import { describe, it, expect, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import {
  FloatingOverlay,
  FLOATING_TOP_STACK_ID,
  FLOATING_BOTTOM_STACK_ID,
  FLOATING_TOP_STACK_CLASS,
  FLOATING_BOTTOM_STACK_CLASS,
} from "@/components/ui/FloatingOverlay";

afterEach(() => {
  document.getElementById(FLOATING_TOP_STACK_ID)?.remove();
  document.getElementById(FLOATING_BOTTOM_STACK_ID)?.remove();
});

describe("FloatingOverlay", () => {
  it("falls back to an in-place fixed non-squashing top overlay when no portal stack exists", () => {
    const { container } = render(
      <FloatingOverlay position="top">
        <div role="alert" className="pointer-events-auto">
          Top notice
        </div>
      </FloatingOverlay>,
    );

    const wrapper = container.querySelector('[data-floating-overlay="top"]');
    expect(wrapper).not.toBeNull();
    expect(wrapper!.className).toBe(FLOATING_TOP_STACK_CLASS);
    expect(wrapper!.className).toContain("fixed");
    expect(wrapper!.className).toContain("pointer-events-none");
    expect(wrapper!.className).toContain("z-[25]");
    expect(wrapper!.className).toContain("top-[calc(11.25rem+env(safe-area-inset-top,0px))]");
    expect(screen.getByRole("alert")).toHaveTextContent("Top notice");
  });

  it("falls back to an in-place fixed bottom overlay respecting --bottom-nav-height", () => {
    const { container } = render(
      <FloatingOverlay position="bottom">
        <div role="status" className="pointer-events-auto">
          Bottom toast
        </div>
      </FloatingOverlay>,
    );

    const wrapper = container.querySelector('[data-floating-overlay="bottom"]');
    expect(wrapper).not.toBeNull();
    expect(wrapper!.className).toBe(FLOATING_BOTTOM_STACK_CLASS);
    expect(wrapper!.className).toContain("fixed");
    expect(wrapper!.className).toContain("pointer-events-none");
    expect(wrapper!.className).toContain("bottom-[calc(var(--bottom-nav-height)+0.75rem)]");
    expect(screen.getByRole("status")).toHaveTextContent("Bottom toast");
  });

  it("portals simultaneous top notices into #floating-top-stack so they stack cleanly without overlap", async () => {
    const stack = document.createElement("div");
    stack.id = FLOATING_TOP_STACK_ID;
    document.body.appendChild(stack);

    render(
      <>
        <FloatingOverlay position="top">
          <div data-testid="notice-a">First</div>
        </FloatingOverlay>
        <FloatingOverlay position="top">
          <div data-testid="notice-b">Second</div>
        </FloatingOverlay>
      </>,
    );

    await waitFor(() => {
      expect(stack.querySelector('[data-testid="notice-a"]')).not.toBeNull();
      expect(stack.querySelector('[data-testid="notice-b"]')).not.toBeNull();
    });
  });

  it("portals simultaneous bottom toasts into #floating-bottom-stack so they stack without colliding", async () => {
    const stack = document.createElement("div");
    stack.id = FLOATING_BOTTOM_STACK_ID;
    document.body.appendChild(stack);

    render(
      <>
        <FloatingOverlay position="bottom">
          <div data-testid="toast-a">Badge</div>
        </FloatingOverlay>
        <FloatingOverlay position="bottom">
          <div data-testid="toast-b">Token</div>
        </FloatingOverlay>
      </>,
    );

    await waitFor(() => {
      expect(stack.querySelector('[data-testid="toast-a"]')).not.toBeNull();
      expect(stack.querySelector('[data-testid="toast-b"]')).not.toBeNull();
    });
  });
});
