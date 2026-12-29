import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

const css = readFileSync(join(process.cwd(), "components/pasture/Pasture.module.css"), "utf8");

describe("Pasture.module.css reduced motion", () => {
  it.each([".spriteBob", ".spriteHop", ".sparkleOverlay"])("stops %s", (selector) => {
    const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    const rule = block.match(/\{\s*([^{}]+)\{\s*animation:\s*none;/);
    expect(rule?.[1].split(",").map((s) => s.trim())).toContain(selector);
  });
});
