import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderWithIntl, renderJa, screen } from "@/components/test-utils/renderWithIntl";
import { PokemonCard } from "@/components/review/PokemonCard";

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));
vi.mock("@/lib/audio/tts", () => ({ speakName: vi.fn() }));

const { hook, context } = vi.hoisted(() => ({
  hook: { current: { name: "Bulbasaur", transliteration: null as string | null } },
  context: { locale: "en" },
}));
vi.mock("@/lib/i18n/useLocalePokemonName", () => ({
  useLocalePokemonName: () => hook.current,
}));
vi.mock("@/lib/i18n/PokemonLocaleContext", () => ({
  usePokemonLocaleContext: () => context,
}));

const props = { spriteUrl: "/sprites/1.png", name: "Bulbasaur", id: 1 };

describe("PokemonCard", () => {
  it("hides the answer on a raised surface before reveal", () => {
    renderWithIntl(<PokemonCard {...props} revealed={false} />);
    expect(screen.getByAltText("A Pokémon sprite, answer hidden")).toBeInTheDocument();
    expect(screen.getByTestId("card-spotlight")).toBeInTheDocument();
    expect(screen.queryByText("Bulbasaur")).toBeNull();
  });

  it("localises the hidden alt text", () => {
    renderJa(<PokemonCard {...props} revealed={false} />);
    expect(screen.getByRole("img").getAttribute("alt")).toContain("ポケモン");
  });

  it("animates the revealed answer only when motion is allowed", () => {
    renderWithIntl(<PokemonCard {...props} revealed />);
    const block = screen.getByText("Bulbasaur").closest('[class*="animate-card-rise"]');
    expect(block).toHaveClass("motion-safe:animate-card-rise");
    expect(screen.getByText("Bulbasaur")).not.toHaveAttribute("lang");
  });

  it("tags a CJK name and its transliteration", () => {
    hook.current = { name: "フシギダネ", transliteration: "Fushigidane" };
    context.locale = "ja";
    renderWithIntl(<PokemonCard {...props} revealed />);
    expect(screen.getByText("フシギダネ")).toHaveAttribute("lang", "ja");
    expect(screen.getByText("Fushigidane")).toHaveAttribute("lang", "ja-Latn");
  });
});
