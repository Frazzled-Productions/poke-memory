/**
 * Single source of truth for the four review-grade colours (#UX-P0-3).
 *
 * Every grade surface (GradeButtons, SwipeHint, PracticeSidebar recents,
 * GradeBreakdownBar, the Stats grade chart) reads from here, so Good is always
 * green and Easy always blue. Before this module the Practice grade buttons
 * painted Good green and Easy blue while the breakdown bar directly beneath
 * painted Good blue and Easy green.
 *
 * `fill` / `fillHover` are the solid button fills; `fg` is the label colour on
 * that fill. `grade-palette.test.ts` enforces `fg` on `fill` >= 4.5:1 (WCAG AA
 * for normal text) and mirrors the hex values against `app/globals.css`, which
 * exposes them as `--grade-*` tokens and the `bg-grade-*` / `text-grade-*-fg`
 * Tailwind utilities.
 */

export type GradeKey = "again" | "hard" | "good" | "easy";

export type GradeColour = { fill: string; fillHover: string; fg: string };

export const GRADE_PALETTE: Record<GradeKey, GradeColour> = {
  again: { fill: "#dc2626", fillHover: "#b91c1c", fg: "#ffffff" },
  hard: { fill: "#b45309", fillHover: "#92400e", fg: "#ffffff" },
  good: { fill: "#047857", fillHover: "#065f46", fg: "#ffffff" },
  easy: { fill: "#0369a1", fillHover: "#075985", fg: "#ffffff" },
};

/** FSRS grade value (1, 2, 4, 5) to its palette key. */
export const GRADE_KEY_BY_VALUE: Record<number, GradeKey> = {
  1: "again",
  2: "hard",
  4: "good",
  5: "easy",
};

/**
 * Tailwind class strings per grade, built on the `--grade-*` tokens in
 * `app/globals.css`. Literal strings so Tailwind's scanner picks them up.
 *
 * - `button`: solid fill + label colour + hover fill + matching focus ring.
 * - `dot`: the solid fill alone (recent-grade dots, breakdown segments).
 * - `text`: the grade hue as text on a page/card surface (>= 4.5:1 on light
 *   and dark surfaces).
 */
export const GRADE_CLASSES: Record<GradeKey, { button: string; dot: string; text: string }> = {
  again: {
    button:
      "bg-grade-again text-grade-again-fg [@media(hover:hover)]:hover:bg-grade-again-hover focus-visible:ring-grade-again",
    dot: "bg-grade-again",
    text: "text-red-700 dark:text-red-300",
  },
  hard: {
    button:
      "bg-grade-hard text-grade-hard-fg [@media(hover:hover)]:hover:bg-grade-hard-hover focus-visible:ring-grade-hard",
    dot: "bg-grade-hard",
    text: "text-amber-800 dark:text-amber-300",
  },
  good: {
    button:
      "bg-grade-good text-grade-good-fg [@media(hover:hover)]:hover:bg-grade-good-hover focus-visible:ring-grade-good",
    dot: "bg-grade-good",
    text: "text-emerald-800 dark:text-emerald-300",
  },
  easy: {
    button:
      "bg-grade-easy text-grade-easy-fg [@media(hover:hover)]:hover:bg-grade-easy-hover focus-visible:ring-grade-easy",
    dot: "bg-grade-easy",
    text: "text-sky-800 dark:text-sky-300",
  },
};
