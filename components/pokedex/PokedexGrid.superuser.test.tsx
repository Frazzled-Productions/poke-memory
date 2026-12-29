import { describe, it, expect, vi } from "vitest";
import { renderWithIntl, screen } from "@/components/test-utils/renderWithIntl";
import type { PokemonCellData } from "@/lib/pokemon/filter";
import PokedexGrid from "@/components/pokedex/PokedexGrid";

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({ flags: { pretendAllMastered: true } }),
}));

const CELL = { id: 1, speciesId: 1, name: "Bulbasaur", cardClass: "locked" } as PokemonCellData;

describe("PokedexGrid - pretendAllMastered", () => {
  it("labels a locked card as mastered", () => {
    renderWithIntl(<PokedexGrid pokemon={[CELL]} />);
    expect(screen.getByRole("link", { name: "Bulbasaur, mastered" })).toBeInTheDocument();
  });
});
