"use client";

/**
 * SwipeHint - directional overlay shown while the user is actively dragging
 * a flip card in a swipe-to-grade gesture (#1052).
 *
 * Displays a grade label (e.g. "Good →" or "← Again") that tracks the swipe
 * direction and increases in opacity when the commit threshold is crossed.
 *
 * Purely decorative: `aria-hidden="true"` so screen-reader users are unaffected.
 * The grade still commits on pointer release even when the user prefers reduced
 * motion - the animation is suppressed but the interaction is preserved.
 */

import { useTranslations } from "next-intl";
import { GRADE_CLASSES, type GradeKey } from "@/lib/theme/grade-palette";
import type { SwipeState } from "@/components/review/useSwipeGrade";
import type { SwipeDirection } from "@/lib/review/swipeGesture";

const GRADE_BY_DIRECTION: Record<SwipeDirection, GradeKey> = {
  right: "good",
  left: "again",
  up: "easy",
  down: "hard",
};

const ARROW_MAP: Record<SwipeDirection, string> = {
  right: "→",
  left: "←",
  up: "↑",
  down: "↓",
};

type Props = {
  swipeState: SwipeState;
};

export function SwipeHint({ swipeState }: Props) {
  const t = useTranslations("practice");
  if (!swipeState.active || swipeState.direction === null) return null;

  const { direction, committed } = swipeState;
  const grade = GRADE_BY_DIRECTION[direction];

  return (
    <div
      aria-hidden="true"
      className={[
        "pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl",
        "transition-opacity duration-100",
        committed ? "opacity-90" : "opacity-40",
      ].join(" ")}
    >
      <span
        className={[
          "flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold shadow-lg",
          GRADE_CLASSES[grade].button,
        ].join(" ")}
      >
        <span className="text-base leading-none" aria-hidden="true">
          {ARROW_MAP[direction]}
        </span>
        {t(grade)}
      </span>
    </div>
  );
}
