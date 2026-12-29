import { expect, it } from "vitest";
import { validateRawFavourite } from "./stored-theme";

it("only retains local numbered sprites", () => {
  const colors = { primary: "#fff", secondary: "#fff", accent: "#fff", fgOnPrimary: "#000" };
  const read = (spriteUrl: string) => validateRawFavourite({ id: 25, colors, spriteUrl })?.spriteUrl;
  expect(read("/sprites/pokemon/25.png")).toBe("/sprites/pokemon/25.png");
  expect(read("https://raw.githubusercontent.com/old")).toBe("/sprites/pokemon/25.png");
  for (const bad of ["//evil.test", "/sprites/pokemon/x.png", "/sprites/pokemon/25.png?a", "data:image/png,"]) {
    expect(read(bad)).toBeNull();
  }
});
