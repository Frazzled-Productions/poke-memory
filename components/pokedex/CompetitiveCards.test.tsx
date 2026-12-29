import { expect, it } from "vitest";
import {
  renderWithIntl,
  screen,
  fireEvent,
} from "@/components/test-utils/renderWithIntl";
import { SEED_POKEMON } from "@/lib/pokemon/seed";
import CompetitiveCards from "./CompetitiveCards";

it.each(["en", "ja", "zh-Hans", "zh-Hant"] as const)(
  "reveals every deck in %s",
  (locale) => {
    renderWithIntl(<CompetitiveCards pokemon={SEED_POKEMON} />, { locale });
    expect(document.querySelector("details")).toHaveClass("bg-surface", "text-surface-fg");
    fireEvent.click(document.querySelector("summary")!);
    const buttons = () => screen.getAllByRole("button");
    const answers = [
      ["4", "4", "4", "4", "0", "0.25", "0.5", "2"],
      ["0", "0", "0", "0", "0", "1", "0", "0", "0", "0", "0.5", "0"],
      ["167", "213", "194"],
    ];
    answers.forEach((deck, mode) => {
      fireEvent.click(buttons()[mode]);
      deck.forEach((answer, i) => {
        fireEvent.click(buttons()[3 + (i % 2)]);
        const status = screen.getByRole("status");
        if (mode === 2) {
          expect(status.textContent).toContain(answer);
        } else {
          expect(status.querySelector("strong span")?.textContent).toBe(answer + "×");
        }
        fireEvent.click(buttons().at(-1)!);
      });
    });
  },
);

it("hides practice without the seed", () => {
  const { container } = renderWithIntl(<CompetitiveCards pokemon={[]} />);
  expect(container).toBeEmptyDOMElement();
});

it("compares both seeded Speed values and identifies the winner", () => {
  renderWithIntl(<CompetitiveCards pokemon={SEED_POKEMON} />);
  fireEvent.click(screen.getByText("Competitive practice"));
  fireEvent.click(screen.getByText("Lv. 50 Speed Tiers"));
  fireEvent.click(screen.getByText("Garchomp"));
  expect(screen.getByRole("status")).toHaveTextContent(
    "Correct! Garchomp · Base → maximum Speed · Charizard 100 → 167 · Garchomp 102 → 169",
  );
});
