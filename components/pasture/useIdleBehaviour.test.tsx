import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import React, { useRef } from "react";
import { useIdleBehaviour, type Placement } from "@/components/pasture/useIdleBehaviour";

describe("useIdleBehaviour rAF lifecycle", () => {
  let intersectionCb: IntersectionObserverCallback | null = null;
  let rafQueue: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelRafSpy: ReturnType<typeof vi.fn>;
  let requestRafSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    intersectionCb = null;
    rafQueue = new Map();
    nextRafId = 1;

    requestRafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    cancelRafSpy = vi.fn((id: number) => {
      rafQueue.delete(id);
    });

    vi.stubGlobal("requestAnimationFrame", requestRafSpy);
    vi.stubGlobal("cancelAnimationFrame", cancelRafSpy);
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: IntersectionObserverCallback) {
          intersectionCb = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: false,
        media: "",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function Harness({ placements }: { placements: Placement[] }) {
    const ref = useRef<HTMLDivElement | null>(null);
    useIdleBehaviour(ref, placements);
    return <div ref={ref} data-testid="zone" />;
  }

  it("cancels rAF completely when off-screen or tab-hidden and resumes cleanly when visible", () => {
    render(<Harness placements={[]} />);

    // Mounted and visible: 1 rAF scheduled.
    expect(requestRafSpy).toHaveBeenCalledTimes(1);
    expect(rafQueue.size).toBe(1);

    // Scroll zone off-screen: rAF must be cancelled and stay at 0 active frames.
    act(() => {
      intersectionCb?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(cancelRafSpy).toHaveBeenCalledTimes(1);
    expect(rafQueue.size).toBe(0);

    // Scroll back on-screen: rAF resumes cleanly.
    act(() => {
      intersectionCb?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(rafQueue.size).toBe(1);

    // Hide browser tab: rAF cancels to 0 active frames.
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(rafQueue.size).toBe(0);

    // Show browser tab again: rAF resumes cleanly.
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(rafQueue.size).toBe(1);
  });
});
