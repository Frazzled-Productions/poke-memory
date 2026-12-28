"use client";

/**
 * useIdleBehaviour - drives Pasture sprite idle animation (#402).
 *
 * Runs a single requestAnimationFrame loop that throttles per-sprite updates
 * to ~8 Hz via TICK_INTERVAL_MS. CSS transforms are written directly to DOM
 * elements so React never re-renders during motion.
 *
 * Pauses automatically when:
 *   - The zone is scrolled out of viewport (IntersectionObserver).
 *   - The browser tab is hidden (visibilitychange).
 *   - OS "Reduce Motion" preference is on (prefers-reduced-motion: reduce).
 *
 * The hook reads `window.__PASTURE_FREEZE_IDLE` at init; when set to `true`
 * (e.g. by the screenshot capture script), the loop is never started.
 */

import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { AnchorSlot, SubRegion } from "@/lib/pasture/zones";
import type { NameReviewCard } from "@/lib/review/session";
import {
  createSpriteState,
  tickSprite,
  type SpriteState,
} from "@/lib/pasture/behavior";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Placement = {
  card: NameReviewCard;
  subRegion: SubRegion;
  anchor: AnchorSlot;
  /** The player's favourite in its highlighted spot (#2187). */
  favourite?: boolean;
};

/** Per-entry in the sprite map - combines DOM ref, band, and tick state. */
type SpriteEntry = {
  el: HTMLElement;
  state: SpriteState;
};

// ---------------------------------------------------------------------------
// Band derivation helpers
// ---------------------------------------------------------------------------

/**
 * Derives the wander band for a placement's sub-region: min/max of the
 * x and y coordinates across all anchor slots in that sub-region.
 * Falls back to a ±3% band around the anchor if the region has < 2 slots.
 */
function deriveBand(
  subRegion: SubRegion,
  anchor: AnchorSlot,
): { bandX0: number; bandX1: number; bandY0: number; bandY1: number } {
  const slots = subRegion.anchorSlots;
  if (slots.length < 2) {
    return {
      bandX0: Math.max(0, anchor.x - 0.03),
      bandX1: Math.min(1, anchor.x + 0.03),
      bandY0: Math.max(0, anchor.y - 0.015),
      bandY1: Math.min(1, anchor.y + 0.015),
    };
  }
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const s of slots) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }
  // Add a small margin so even a narrow band allows visible drift.
  const xMargin = Math.max(0.02, (maxX - minX) * 0.05);
  const yMargin = Math.max(0.008, (maxY - minY) * 0.5);
  return {
    bandX0: Math.max(0, minX - xMargin),
    bandX1: Math.min(1, maxX + xMargin),
    bandY0: Math.max(0, minY - yMargin),
    bandY1: Math.min(1, maxY + yMargin),
  };
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

declare global {
  interface Window {
    __PASTURE_FREEZE_IDLE?: boolean;
  }
}

export function useIdleBehaviour(
  zoneRef: RefObject<HTMLElement | null>,
  placements: Placement[],
): void {
  // Store sprite map in a ref so the rAF loop always reads the latest without
  // triggering re-renders.
  const spriteMapRef = useRef<Map<number, SpriteEntry>>(new Map());
  const rafRef = useRef<number | null>(null);
  const isVisibleRef = useRef(true);
  const docVisibleRef = useRef(true);
  const frozenRef = useRef(false);

  useEffect(() => {
    const container = zoneRef.current;
    if (!container) return;

    // Freeze flag - set by screenshot script before page JS runs.
    if (typeof window !== "undefined" && window.__PASTURE_FREEZE_IDLE) {
      frozenRef.current = true;
      return;
    }

    // prefers-reduced-motion check.
    const motionQuery =
      typeof window !== "undefined"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (motionQuery?.matches) {
      frozenRef.current = true;
      return;
    }

    // Build sprite map - query [data-sprite-id] elements inside container.
    const map = spriteMapRef.current;
    map.clear();

    const now = performance.now();

    for (const { card, subRegion, anchor } of placements) {
      const el = container.querySelector<HTMLElement>(
        `[data-sprite-id="${card.id}"]`,
      );
      if (!el) continue;

      const band = deriveBand(subRegion, anchor);
      const state = createSpriteState(
        anchor.x,
        anchor.y,
        band.bandX0,
        band.bandX1,
        band.bandY0,
        band.bandY1,
        now,
      );
      map.set(card.id, { el, state });
    }

    function stopLoop() {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    }

    function startLoop() {
      if (
        rafRef.current === null &&
        isVisibleRef.current &&
        docVisibleRef.current &&
        !frozenRef.current
      ) {
        rafRef.current = requestAnimationFrame(loop);
      }
    }

    // IntersectionObserver - cancel rAF when zone is off-screen, resume when visible.
    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisibleRef.current = entry.isIntersecting;
        if (entry.isIntersecting) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0 },
    );
    observer.observe(container);

    // visibilitychange - cancel rAF when tab is hidden, resume when visible.
    function onVisibility() {
      docVisibleRef.current = document.visibilityState === "visible";
      if (docVisibleRef.current) {
        startLoop();
      } else {
        stopLoop();
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    docVisibleRef.current = document.visibilityState === "visible";

    // prefers-reduced-motion live change listener.
    function onMotionChange(e: MediaQueryListEvent) {
      frozenRef.current = e.matches;
      if (e.matches) {
        stopLoop();
        // Reset all transforms so sprites settle cleanly.
        for (const [, entry] of spriteMapRef.current) {
          entry.el.style.transform = "";
        }
      } else {
        startLoop();
      }
    }
    motionQuery?.addEventListener("change", onMotionChange);

    // rAF loop - checks visibility BEFORE scheduling the next frame so zero
    // callbacks fire while off-screen, tab-hidden, or reduced-motion.
    function loop() {
      rafRef.current = null;

      if (!isVisibleRef.current || !docVisibleRef.current || frozenRef.current) {
        return;
      }

      const t = performance.now();
      for (const [, entry] of spriteMapRef.current) {
        const result = tickSprite(entry.state, t);
        if (!result.changed) continue;

        // Translate within zone: delta from the sprite's true anchor in
        // percentage points. At rest (state.x === anchorX) this is exactly
        // zero, so the sprite never shifts from where React placed it.
        const pctX = (result.x - entry.state.anchorX) * 100;
        const pctY = (result.y - entry.state.anchorY) * 100;

        entry.el.style.transform =
          `translate(${pctX}%, ${pctY}%) translateY(${result.jumpOffsetPx}px) ` +
          `scale(${result.squashX}, ${result.squashY})`;
      }

      rafRef.current = requestAnimationFrame(loop);
    }

    startLoop();

    return () => {
      stopLoop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery?.removeEventListener("change", onMotionChange);
      // Clear transforms on unmount so there's no residual state.
      for (const [, entry] of spriteMapRef.current) {
        entry.el.style.transform = "";
      }
      map.clear();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneRef, placements]);
}
