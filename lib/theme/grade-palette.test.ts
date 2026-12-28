import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GRADE_PALETTE, GRADE_CLASSES, GRADE_KEY_BY_VALUE, type GradeKey } from "./grade-palette";
import { contrastRatio } from "./contrast";

const KEYS: GradeKey[] = ["again", "hard", "good", "easy"];
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

describe("GRADE_PALETTE", () => {
  it.each(KEYS)("%s label meets WCAG AA (>= 4.5:1) on its fill and hover fill", (key) => {
    const { fill, fillHover, fg } = GRADE_PALETTE[key];
    expect(contrastRatio(fg, fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fg, fillHover)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(KEYS)("%s tokens in app/globals.css match the TypeScript palette", (key) => {
    const { fill, fillHover, fg } = GRADE_PALETTE[key];
    expect(css).toContain(`--grade-${key}: ${fill};`);
    expect(css).toContain(`--grade-${key}-hover: ${fillHover};`);
    expect(css).toContain(`--grade-${key}-fg: ${fg};`);
    expect(css).toContain(`--color-grade-${key}: var(--grade-${key});`);
  });

  it("maps FSRS grade values to keys (Good green, Easy blue)", () => {
    expect(GRADE_KEY_BY_VALUE).toEqual({ 1: "again", 2: "hard", 4: "good", 5: "easy" });
    expect(GRADE_CLASSES.good.dot).toBe("bg-grade-good");
    expect(GRADE_CLASSES.easy.dot).toBe("bg-grade-easy");
  });

  it("button classes pair each fill with its own label colour", () => {
    for (const key of KEYS) {
      expect(GRADE_CLASSES[key].button).toContain(`bg-grade-${key} `);
      expect(GRADE_CLASSES[key].button).toContain(`text-grade-${key}-fg`);
    }
  });
});
