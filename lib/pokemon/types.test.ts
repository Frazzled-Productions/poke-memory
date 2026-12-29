import { describe, it, expect } from "vitest";
import { POKEMON_TYPES, TYPE_COLORS } from "./types";
import { contrastRatio } from "@/lib/theme/contrast";

/** Text classes the palette may use, as the hex Tailwind renders. */
const TEXT_HEX: Record<string, string> = {
  "text-white": "#ffffff",
  "text-zinc-900": "#18181b",
};

function fillHex(bg: string): string {
  const m = /^bg-\[(#[0-9a-f]{6})\]$/.exec(bg);
  if (m === null) throw new Error(`Type fill must be a literal hex arbitrary value: ${bg}`);
  return m[1];
}

describe("TYPE_COLORS", () => {
  it("covers every Pokémon type exactly", () => {
    expect(Object.keys(TYPE_COLORS).sort()).toEqual([...POKEMON_TYPES].sort());
  });

  it.each([...POKEMON_TYPES])("%s badge text meets WCAG AA (>= 4.5:1) on its fill", (type) => {
    const { bg, text } = TYPE_COLORS[type];
    const fg = TEXT_HEX[text];
    expect(fg, `unknown text class ${text}`).toBeDefined();
    expect(contrastRatio(fg, fillHex(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it("all 18 fills are distinct", () => {
    const fills = POKEMON_TYPES.map((t) => fillHex(TYPE_COLORS[t].bg));
    expect(new Set(fills).size).toBe(fills.length);
  });
});
