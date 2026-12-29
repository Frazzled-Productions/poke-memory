import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { renderWithIntl, screen } from "@/components/test-utils/renderWithIntl";
import { CryButton } from "@/components/pokedex/CryButton";

const { mockPlayCry } = vi.hoisted(() => ({ mockPlayCry: vi.fn() }));
vi.mock("@/lib/audio/cry", () => ({ playCry: mockPlayCry }));

describe("CryButton", () => {
  it("renders nothing without a cry", () => {
    const { container } = renderWithIntl(<CryButton cryUrl={null} label="Pikachu" />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ["en", "Play Pikachu cry", "Play cry"],
    ["ja", "Pikachuの鳴き声を再生", "鳴き声を再生"],
    ["zh-Hans", "播放Pikachu的叫声", "播放叫声"],
    ["zh-Hant", "播放Pikachu的叫聲", "播放叫聲"],
  ] as const)("localises its label and text (%s)", (locale, label, text) => {
    renderWithIntl(<CryButton cryUrl="/c.ogg" label="Pikachu" />, { locale });
    expect(screen.getByRole("button", { name: label })).toHaveTextContent(text);
  });

  it("has a 44 px target, a decorative icon, and plays the cry", async () => {
    renderWithIntl(<CryButton cryUrl="/c.ogg" label="Pikachu" />);
    const btn = screen.getByRole("button");
    expect(btn).toHaveClass("min-h-11", "min-w-11");
    expect(btn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    await userEvent.click(btn);
    expect(mockPlayCry).toHaveBeenCalledWith("/c.ogg");
  });
});
