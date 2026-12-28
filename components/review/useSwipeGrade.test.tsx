import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import React, { useRef } from "react";
import { useSwipeGrade } from "@/components/review/useSwipeGrade";
import type { Grade } from "@/lib/review/session";

const mockTriggerHaptic = vi.fn();
vi.mock("@/lib/review/haptic", () => ({
  triggerHaptic: (...args: unknown[]) => mockTriggerHaptic(...args),
}));

function makePointerEvent(
  type: string,
  coords: { clientX: number; clientY: number; pointerId?: number; isPrimary?: boolean },
): Event {
  const evt = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(evt, "clientX", { value: coords.clientX });
  Object.defineProperty(evt, "clientY", { value: coords.clientY });
  Object.defineProperty(evt, "pointerId", { value: coords.pointerId ?? 1 });
  Object.defineProperty(evt, "isPrimary", { value: coords.isPrimary ?? true });
  return evt;
}

describe("useSwipeGrade", () => {
  let reducedMotion = false;

  beforeEach(() => {
    reducedMotion = false;
    mockTriggerHaptic.mockClear();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion") ? reducedMotion : false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not re-render React on every pointermove pixel during a 60-step drag", () => {
    let renderCount = 0;
    const onGrade = vi.fn<(g: Grade) => void>();

    function Harness() {
      renderCount += 1;
      const ref = useRef<HTMLDivElement | null>(null);
      const { swipeState } = useSwipeGrade({
        targetRef: ref,
        onGrade,
        enabled: true,
        grading: false,
      });
      return (
        <div
          ref={ref}
          data-testid="card"
          data-active={String(swipeState.active)}
          data-direction={swipeState.active ? String(swipeState.direction) : "none"}
          data-committed={swipeState.active ? String(swipeState.committed) : "false"}
        />
      );
    }

    const { getByTestId } = render(<Harness />);
    const card = getByTestId("card");
    const rendersAfterMount = renderCount;

    fireEvent(card, makePointerEvent("pointerdown", { clientX: 100, clientY: 100 }));

    // Simulate 60 high-frequency pointermove events dragging right from 100 -> 220px.
    for (let i = 1; i <= 60; i++) {
      fireEvent(card, makePointerEvent("pointermove", { clientX: 100 + i * 2, clientY: 100 }));
    }

    // Only state transitions (dead-zone -> direction uncommitted -> direction committed)
    // should trigger React renders - never 60 renders.
    const rendersDuringDrag = renderCount - rendersAfterMount;
    expect(rendersDuringDrag).toBeLessThanOrEqual(3);

    // Imperative DOM transform uses GPU-composited translate3d with subtle tilt.
    expect(card.style.transform).toContain("translate3d(");
    expect(card.style.transform).toContain("rotate(");
    expect(card.dataset.active).toBe("true");
    expect(card.dataset.direction).toBe("right");
    expect(card.dataset.committed).toBe("true");

    // Commit-threshold haptic fired exactly once on the uncommitted -> committed edge.
    expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
    expect(mockTriggerHaptic).toHaveBeenCalledWith(4, null);

    fireEvent(card, makePointerEvent("pointerup", { clientX: 220, clientY: 100 }));
    expect(onGrade).toHaveBeenCalledWith(4);
    expect(card.dataset.active).toBe("false");
  });

  it("suppresses transform under prefers-reduced-motion while still committing swipe grades", () => {
    reducedMotion = true;
    const onGrade = vi.fn<(g: Grade) => void>();

    function Harness() {
      const ref = useRef<HTMLDivElement | null>(null);
      useSwipeGrade({ targetRef: ref, onGrade, enabled: true, grading: false });
      return <div ref={ref} data-testid="card" />;
    }

    const { getByTestId } = render(<Harness />);
    const card = getByTestId("card");

    fireEvent(card, makePointerEvent("pointerdown", { clientX: 200, clientY: 100 }));
    fireEvent(card, makePointerEvent("pointermove", { clientX: 80, clientY: 100 }));
    expect(card.style.transform).toBe("");
    fireEvent(card, makePointerEvent("pointerup", { clientX: 80, clientY: 100 }));
    expect(onGrade).toHaveBeenCalledWith(1);
  });

  it("cancels cleanly on pointercancel without grading", () => {
    const onGrade = vi.fn<(g: Grade) => void>();

    function Harness() {
      const ref = useRef<HTMLDivElement | null>(null);
      const { swipeState } = useSwipeGrade({
        targetRef: ref,
        onGrade,
        enabled: true,
        grading: false,
      });
      return <div ref={ref} data-testid="card" data-active={String(swipeState.active)} />;
    }

    const { getByTestId } = render(<Harness />);
    const card = getByTestId("card");

    fireEvent(card, makePointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    fireEvent(card, makePointerEvent("pointermove", { clientX: 100, clientY: 50 }));
    expect(card.style.transform).toContain("translate3d(0px,");
    expect(card.style.transform).not.toContain("rotate(");
    fireEvent(card, makePointerEvent("pointercancel", { clientX: 100, clientY: 50 }));
    expect(onGrade).not.toHaveBeenCalled();
    expect(card.dataset.active).toBe("false");
  });
});
