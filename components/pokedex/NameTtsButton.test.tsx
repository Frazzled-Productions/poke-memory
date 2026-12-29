import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { renderWithIntl, screen } from "@/components/test-utils/renderWithIntl";
import { NameTtsButton, REVEAL_SPEAK_BUTTON_CLASS, INLINE_SPEAK_BUTTON_CLASS } from "@/components/pokedex/NameTtsButton";

const { mockSpeakName } = vi.hoisted(() => ({ mockSpeakName: vi.fn() }));
vi.mock("@/lib/audio/tts", () => ({ speakName: mockSpeakName }));

describe("NameTtsButton", () => {
  it('renders the correct aria-label', () => {
    renderWithIntl(<NameTtsButton name="pikachu" />);
    expect(screen.getByRole("button", { name: "Hear pikachu" })).toBeInTheDocument();
  });

  it('defaults to the "reveal" size', () => {
    renderWithIntl(<NameTtsButton name="pikachu" />);
    const btn = screen.getByRole("button", { name: "Hear pikachu" });
    expect(btn).toHaveClass("h-11", "w-11");
  });

  it('applies the "inline" size classes when size="inline"', () => {
    renderWithIntl(<NameTtsButton name="pikachu" size="inline" />);
    const btn = screen.getByRole("button", { name: "Hear pikachu" });
    expect(btn).toHaveClass("h-7", "w-7", "ml-1", "inline-flex");
  });

  it('applies the "reveal" size classes when size="reveal"', () => {
    renderWithIntl(<NameTtsButton name="pikachu" size="reveal" />);
    const btn = screen.getByRole("button", { name: "Hear pikachu" });
    expect(btn).toHaveClass("h-11", "w-11", "flex");
  });

  it("calls speakName with the correct name and id on click", async () => {
    const user = userEvent.setup();
    renderWithIntl(<NameTtsButton name="bulbasaur" id={1} />);
    await user.click(screen.getByRole("button", { name: "Hear bulbasaur" }));
    expect(mockSpeakName).toHaveBeenCalledWith("bulbasaur", 1);
  });

  it("calls speakName without an id when id is omitted", async () => {
    const user = userEvent.setup();
    renderWithIntl(<NameTtsButton name="mewtwo" />);
    await user.click(screen.getByRole("button", { name: "Hear mewtwo" }));
    expect(mockSpeakName).toHaveBeenCalledWith("mewtwo", undefined);
  });

  it("exports REVEAL_SPEAK_BUTTON_CLASS matching the reveal button className", () => {
    renderWithIntl(<NameTtsButton name="test" size="reveal" />);
    const btn = screen.getByRole("button", { name: "Hear test" });
    // Spot-check key tokens from the exported constant
    expect(REVEAL_SPEAK_BUTTON_CLASS).toContain("h-11");
    expect(REVEAL_SPEAK_BUTTON_CLASS).toContain("w-11");
    // The button's className should include all tokens
    for (const token of REVEAL_SPEAK_BUTTON_CLASS.split(" ")) {
      expect(btn.className).toContain(token);
    }
  });

  it("exports INLINE_SPEAK_BUTTON_CLASS matching the inline button className", () => {
    renderWithIntl(<NameTtsButton name="test" size="inline" />);
    const btn = screen.getByRole("button", { name: "Hear test" });
    expect(INLINE_SPEAK_BUTTON_CLASS).toContain("h-7");
    expect(INLINE_SPEAK_BUTTON_CLASS).toContain("w-7");
    expect(INLINE_SPEAK_BUTTON_CLASS).toContain("ml-1");
    for (const token of INLINE_SPEAK_BUTTON_CLASS.split(" ")) {
      expect(btn.className).toContain(token);
    }
  });

  it.each([
    ["en", "Hear pikachu"],
    ["ja", "pikachu を聞く"],
    ["zh-Hans", "听 pikachu 的发音"],
    ["zh-Hant", "聆聽 pikachu 的發音"],
  ] as const)("localises the aria-label (%s)", (locale, label) => {
    renderWithIntl(<NameTtsButton name="pikachu" />, { locale });
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
  });

  it("draws a decorative SVG icon, not an emoji", () => {
    renderWithIntl(<NameTtsButton name="pikachu" />);
    const btn = screen.getByRole("button");
    expect(btn.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(btn).toHaveTextContent("");
  });

  it('extends the inline hit area beyond the visible 28 px', () => {
    renderWithIntl(<NameTtsButton name="pikachu" size="inline" />);
    expect(screen.getByRole("button")).toHaveClass("relative", "after:absolute", "after:-inset-2");
  });
});
