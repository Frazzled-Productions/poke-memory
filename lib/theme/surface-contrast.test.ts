/**
 * Card-text contrast across every intensity (UX-P0-4).
 *
 * Mirrors the sRGB `color-mix` surface recipes in app/globals.css and checks
 * that `--surface-fg` (and `--surface-muted`) stay readable on `--surface`
 * and `--surface-raised` for every curated mascot and the brand default. The
 * old `full` light theme inherited `--foreground: --theme-fg-on-primary`
 * (white) on pastel surfaces: 1.43:1.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CURATED_POKEMON, BRAND_DEFAULT_COLORS } from "./curated-pokemon";
import { contrastRatio } from "./contrast";

const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

function mix(a: string, b: string, pct: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const out = [1, 3, 5].map((i) =>
    Math.round(ch(a, i) * pct + ch(b, i) * (1 - pct)).toString(16).padStart(2, "0"),
  );
  return `#${out.join("")}`;
}

/** [surface %, surface base, raised %, raised base] per intensity + scheme, as in globals.css. */
const RECIPES = {
  "accents/light": [0.04, "#ffffff", 0.09, "#ffffff"],
  "accents/dark": [0.14, "#2a2a2e", 0.22, "#3a3a3e"],
  "tinted/light": [0.12, "#ffffff", 0.22, "#ffffff"],
  "tinted/dark": [0.24, "#2a2a2e", 0.32, "#3a3a3e"],
  "full/light": [0.22, "#ffffff", 0.32, "#ffffff"],
  "full/dark": [0.3, "#333338", 0.25, "#3f3f45"],
} as const;

const SURFACE_FG = { light: "#171717", dark: "#ededed" };
const SURFACE_MUTED = { light: "#52525b", dark: "#d4d4d8" };

const palettes = [
  { name: "Brand default", colors: BRAND_DEFAULT_COLORS },
  ...CURATED_POKEMON,
];

describe("surface text tokens", () => {
  it("globals.css declares the light and dark surface text tokens used here", () => {
    expect(css).toContain(`--surface-fg: ${SURFACE_FG.light};`);
    expect(css).toContain(`--surface-muted: ${SURFACE_MUTED.light};`);
    expect(css).toContain(`--surface-fg: ${SURFACE_FG.dark};`);
    expect(css).toContain(`--surface-muted: ${SURFACE_MUTED.dark};`);
  });

  it("globals.css still uses the surface recipes mirrored in this test", () => {
    for (const [key, [sp, sb, rp, rb]] of Object.entries(RECIPES)) {
      if (key.startsWith("accents/light")) continue; // :root baseline uses the same shape
      expect(css, key).toContain(`var(--theme-primary) ${Math.round(sp * 100)}%, ${sb})`);
      expect(css, key).toContain(`var(--theme-primary) ${Math.round(rp * 100)}%, ${rb})`);
    }
  });

  for (const p of palettes) {
    for (const [key, [sp, sb, rp, rb]] of Object.entries(RECIPES)) {
      const scheme = key.endsWith("dark") ? "dark" : "light";
      it(`${p.name} ${key}: card text >= 4.5:1 on surface and raised surface`, () => {
        const surface = mix(p.colors.primary, sb, sp);
        const raised = mix(p.colors.primary, rb, rp);
        for (const bg of [surface, raised]) {
          expect(contrastRatio(SURFACE_FG[scheme], bg)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(SURFACE_MUTED[scheme], bg)).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }

  it("full light card text clears 7:1 (AAA) for the brand default", () => {
    const surface = mix(BRAND_DEFAULT_COLORS.primary, "#ffffff", 0.22);
    expect(contrastRatio(SURFACE_FG.light, surface)).toBeGreaterThanOrEqual(7);
    // The regression this guards: white canvas text on that pastel surface.
    expect(contrastRatio("#ffffff", surface)).toBeLessThan(1.6);
  });
});
