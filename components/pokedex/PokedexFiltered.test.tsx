/**
 * Component tests for PokedexFiltered.
 *
 * Covers:
 *   - Filter disclosure: collapsed by default, toggle expands/collapses,
 *     aria-expanded reflects state.
 *   - Active-filter count badge: shown when filters are active and panel is
 *     collapsed, hidden when panel is open.
 *   - countActiveFilters across all five filter axes (query, types, gen,
 *     hasAlternateForms, masteryStatus).
 *   - Filtered grid: PokedexGrid receives the correctly filtered pokemon list.
 *   - URL updates: router.replace is called with the correct path when filters
 *     change via the FilterBar callbacks.
 *   - Superuser pretendAllMastered: overrides mastery filter to "all".
 *   - Sort: URL-driven; onSortChange updates URL; sort state is passed to FilterBar.
 *   - i18n (#1369): "Filters" button and active-filter badge render via t() keys.
 */

import { renderWithIntl, renderJa, screen, act, waitFor, fireEvent } from "@/components/test-utils/renderWithIntl";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// next/navigation mocks - must be declared before the component import.
// ---------------------------------------------------------------------------

const mockReplace = vi.fn();
const mockSearchParams = { value: new URLSearchParams() };

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams.value,
  useRouter: () => ({ replace: mockReplace }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// ---------------------------------------------------------------------------
// Superuser context.
// ---------------------------------------------------------------------------

const mockFlags = { pretendAllMastered: false };

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({ flags: mockFlags }),
}));

// ---------------------------------------------------------------------------
// PokedexFilterBar and PokedexGrid are stubbed so tests focus on
// PokedexFiltered's own logic rather than these sub-components' internals.
// ---------------------------------------------------------------------------

vi.mock("@/components/pokedex/PokedexFilterBar", () => ({
  default: ({
    filters,
    sort,
    onQueryChange,
    onTypeToggle,
    onGenChange,
    onAlternateFormsToggle,
    onMasteryChange,
    onSortChange,
    superuserMasteryLocked,
  }: {
    filters: { query: string; types: string[]; gen: number | null; hasAlternateForms: boolean; masteryStatus: string };
    sort: string;
    onQueryChange: (q: string) => void;
    onTypeToggle: (type: string) => void;
    onGenChange: (gen: number | null) => void;
    onAlternateFormsToggle: () => void;
    onMasteryChange: (status: string) => void;
    onSortChange: (sort: string) => void;
    superuserMasteryLocked?: boolean;
  }) => (
    <div data-testid="filter-bar" data-mastery-locked={String(superuserMasteryLocked)} data-sort={sort}>
      <input
        aria-label="filter-query"
        value={filters.query}
        onChange={(e) => onQueryChange(e.target.value)}
      />
      <button onClick={() => onTypeToggle("fire")}>Toggle Fire</button>
      <button onClick={() => onGenChange(1)}>Gen 1</button>
      <button onClick={() => onGenChange(2)}>Gen 2</button>
      <button onClick={() => onGenChange(null)}>All Gens</button>
      <button onClick={onAlternateFormsToggle}>Has Forms</button>
      <button onClick={() => onMasteryChange("mastered")}>Mastered</button>
      <button onClick={() => onMasteryChange("new")}>New</button>
      <button onClick={() => onMasteryChange("learning")}>Learning</button>
      <button onClick={() => onMasteryChange("all")}>All Mastery</button>
      <button onClick={() => onSortChange("alphabetical")}>Sort Alphabetical</button>
      <button onClick={() => onSortChange("closest-to-mastery")}>Sort Mastery</button>
      <button onClick={() => onSortChange("national")}>Sort National</button>
    </div>
  ),
}));

// PokedexGrid stub: renders a list with each pokemon's name so tests can assert
// which pokemon ended up in the filtered result.
vi.mock("@/components/pokedex/PokedexGrid", () => ({
  default: ({ pokemon }: { pokemon: Array<{ id: number; name: string }> }) => (
    <ul data-testid="pokedex-grid">
      {pokemon.map((p) => (
        <li key={p.id}>{p.name}</li>
      ))}
    </ul>
  ),
}));

// ---------------------------------------------------------------------------
// Import component under test after mocks.
// ---------------------------------------------------------------------------

import PokedexFiltered from "@/components/pokedex/PokedexFiltered";
import type { PokemonCellData } from "@/lib/pokemon/filter";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

function makeCell(
  overrides: Partial<PokemonCellData> & { id: number; name: string },
): PokemonCellData {
  return {
    speciesId: overrides.id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: overrides.name,
    spriteUrl: `/sprites/pokemon/${overrides.id}.png`,
    types: ["normal"],
    stats: { hp: 1, attack: 1, defense: 1, specialAttack: 1, specialDefense: 1, speed: 1 },
    flavorText: "",
    flavorTexts: [""],
    evolutionChain: [],
    height: 1,
    weight: 1,
    baseExperience: 1,
    genus: "",
    generation: "generation-i",
    captureRate: null,
    baseHappiness: null,
    growthRate: null,
    habitat: null,
    genderRate: null,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    cardClass: "locked",
    ...overrides,
  };
}

const BULBASAUR = makeCell({ id: 1, name: "Bulbasaur", types: ["grass", "poison"], cardClass: "mastered" });
const CHARMANDER = makeCell({ id: 4, name: "Charmander", types: ["fire"], cardClass: "learning" });
const SQUIRTLE = makeCell({ id: 7, name: "Squirtle", types: ["water"], cardClass: "locked" });
const SAMPLE = [BULBASAUR, CHARMANDER, SQUIRTLE];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function setSearchParams(params: Record<string, string>) {
  mockSearchParams.value = new URLSearchParams(params);
}

// ---------------------------------------------------------------------------
// Tests - filter disclosure
// ---------------------------------------------------------------------------

describe("PokedexFiltered - filter disclosure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams.value = new URLSearchParams();
    mockFlags.pretendAllMastered = false;
  });

  it("renders the 'Filters' toggle button", () => {
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByRole("button", { name: /Filters/i })).toBeInTheDocument();
  });

  it("filter panel is hidden by default (aria-expanded false)", () => {
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const button = screen.getByRole("button", { name: /Filters/i });
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("filter bar is not visible before the toggle is clicked", () => {
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    // The panel div has hidden attribute; the FilterBar is in the DOM but not visible.
    expect(screen.getByTestId("filter-bar").closest("[hidden]")).toBeTruthy();
  });

  it("clicking the toggle button expands the panel (aria-expanded true)", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    const button = screen.getByRole("button", { name: /Filters/i });
    await user.click(button);

    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("clicking the toggle a second time collapses the panel", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    const button = screen.getByRole("button", { name: /Filters/i });
    await user.click(button);
    await user.click(button);

    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("aria-controls references the panel element", () => {
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const button = screen.getByRole("button", { name: /Filters/i });
    const panelId = button.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    const panel = document.getElementById(panelId!);
    expect(panel).toBeTruthy();
  });

  it("filter panel is visible after the toggle is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));

    // After opening, the hidden attribute should be gone.
    expect(screen.getByTestId("filter-bar").closest("[hidden]")).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// Tests - active-filter count badge
// ---------------------------------------------------------------------------

describe("PokedexFiltered - active-filter count badge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFlags.pretendAllMastered = false;
  });

  it("badge is not shown when no filters are active", () => {
    mockSearchParams.value = new URLSearchParams();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    // No badge element - aria-label pattern "N active filter"
    expect(screen.queryByLabelText(/active filter/i)).not.toBeInTheDocument();
  });

  it("shows badge with count 1 when query filter is active (panel collapsed)", () => {
    setSearchParams({ q: "bulba" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();
  });

  it("shows badge with count 1 when type filter is active", () => {
    setSearchParams({ type: "fire" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();
  });

  it("shows badge with count 1 when gen filter is active", () => {
    setSearchParams({ gen: "1" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();
  });

  it("shows badge with count 1 when hasAlternateForms is active", () => {
    setSearchParams({ forms: "1" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();
  });

  it("shows badge with count 1 when masteryStatus filter is active", () => {
    setSearchParams({ mastery: "mastered" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();
  });

  it("shows badge with count 2 when two filters are active", () => {
    setSearchParams({ q: "char", type: "fire" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("2 active filters")).toBeInTheDocument();
  });

  it("shows badge with count 5 when all five filter axes are active", () => {
    setSearchParams({
      q: "pika",
      type: "electric",
      gen: "1",
      forms: "1",
      mastery: "mastered",
    });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("5 active filters")).toBeInTheDocument();
  });

  it("badge is hidden when the panel is open (even with active filters)", async () => {
    setSearchParams({ q: "bulba" });
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    // Badge visible while closed.
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();

    // Open the panel.
    await user.click(screen.getByRole("button", { name: /Filters/i }));

    // Badge should be gone while panel is open.
    expect(screen.queryByLabelText(/active filter/i)).not.toBeInTheDocument();
  });

  it("badge uses singular label for exactly 1 active filter", () => {
    setSearchParams({ gen: "2" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1 active filter")).toBeInTheDocument();
    expect(screen.queryByLabelText("1 active filters")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests - grid rendering / filter application
// ---------------------------------------------------------------------------

describe("PokedexFiltered - grid receives filtered pokemon", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams.value = new URLSearchParams();
    mockFlags.pretendAllMastered = false;
  });

  it("renders all pokemon when no filters are active", () => {
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).toHaveTextContent("Bulbasaur");
    expect(grid).toHaveTextContent("Charmander");
    expect(grid).toHaveTextContent("Squirtle");
  });

  it("filters grid by name query from URL", () => {
    setSearchParams({ q: "char" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).toHaveTextContent("Charmander");
    expect(grid).not.toHaveTextContent("Bulbasaur");
    expect(grid).not.toHaveTextContent("Squirtle");
  });

  it("filters grid by mastery status from URL", () => {
    setSearchParams({ mastery: "mastered" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).toHaveTextContent("Bulbasaur");
    expect(grid).not.toHaveTextContent("Charmander");
    expect(grid).not.toHaveTextContent("Squirtle");
  });

  it("filters grid to only learning pokemon when mastery=learning", () => {
    setSearchParams({ mastery: "learning" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).not.toHaveTextContent("Bulbasaur");
    expect(grid).toHaveTextContent("Charmander");
    expect(grid).not.toHaveTextContent("Squirtle");
  });

  it("filters grid to only new (locked) pokemon when mastery=new", () => {
    setSearchParams({ mastery: "new" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).not.toHaveTextContent("Bulbasaur");
    expect(grid).not.toHaveTextContent("Charmander");
    expect(grid).toHaveTextContent("Squirtle");
  });

  it("filters to empty when mastery=learning and all are mastered (pretendAllMastered)", () => {
    // With pretendAllMastered=true, effectiveMasteryStatus is forced to "all".
    mockFlags.pretendAllMastered = true;
    setSearchParams({ mastery: "learning" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    // All three should still appear because mastery override kicks in.
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).toHaveTextContent("Bulbasaur");
    expect(grid).toHaveTextContent("Charmander");
    expect(grid).toHaveTextContent("Squirtle");
  });

  it("filters to empty when mastery=new and all are mastered (pretendAllMastered)", () => {
    mockFlags.pretendAllMastered = true;
    setSearchParams({ mastery: "new" });
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    const grid = screen.getByTestId("pokedex-grid");
    expect(grid).toHaveTextContent("Bulbasaur");
    expect(grid).toHaveTextContent("Charmander");
    expect(grid).toHaveTextContent("Squirtle");
  });

  it("passes superuserMasteryLocked=true to FilterBar when pretendAllMastered is on", async () => {
    mockFlags.pretendAllMastered = true;
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    // Open the panel so FilterBar is visible.
    await user.click(screen.getByRole("button", { name: /Filters/i }));
    expect(screen.getByTestId("filter-bar")).toHaveAttribute("data-mastery-locked", "true");
  });
});

// ---------------------------------------------------------------------------
// Tests - URL updates via FilterBar callbacks
// ---------------------------------------------------------------------------

describe("PokedexFiltered - URL updates from FilterBar callbacks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams.value = new URLSearchParams();
    mockFlags.pretendAllMastered = false;
  });

  it("calls router.replace with the gen filter when Gen 1 is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    // Open the filter panel first.
    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Gen 1" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("gen=1"),
        expect.any(Object),
      );
    });
  });

  it("calls router.replace with '/pokedex' when gen is reset to null", async () => {
    // Start with gen=1 active.
    setSearchParams({ gen: "1" });
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "All Gens" }));

    await waitFor(() => {
      // With gen cleared and no other filters the URL should be plain /pokedex.
      expect(mockReplace).toHaveBeenCalledWith("/pokedex", expect.any(Object));
    });
  });

  it("calls router.replace with mastery filter when Mastered is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Mastered" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("mastery=mastered"),
        expect.any(Object),
      );
    });
  });

  it("calls router.replace with mastery=new when New is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "New" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("mastery=new"),
        expect.any(Object),
      );
    });
  });

  it("calls router.replace with mastery=learning when Learning is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Learning" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("mastery=learning"),
        expect.any(Object),
      );
    });
  });

  it("calls router.replace with the type filter when Fire is toggled", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Toggle Fire" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("type=fire"),
        expect.any(Object),
      );
    });
  });

  it("calls router.replace with forms=1 when Has Forms is toggled", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Has Forms" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("forms=1"),
        expect.any(Object),
      );
    });
  });

  it("debounces query input: router.replace is called after text changes", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.type(screen.getByLabelText("filter-query"), "bul");

    // After typing, wait for the 150 ms debounce to fire.
    await waitFor(
      () => {
        expect(mockReplace).toHaveBeenCalledWith(
          expect.stringContaining("q=bul"),
          expect.any(Object),
        );
      },
      { timeout: 1000 },
    );
  });

  it("calls router.replace with sort=alphabetical when Sort Alphabetical is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Sort Alphabetical" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("sort=alphabetical"),
        expect.any(Object),
      );
    });
  });

  it("calls router.replace with sort=closest-to-mastery when Sort Mastery is clicked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Sort Mastery" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("sort=closest-to-mastery"),
        expect.any(Object),
      );
    });
  });

  it("omits sort param from URL when national sort is selected (default)", async () => {
    // Start with a non-national sort active in the URL.
    mockSearchParams.value = new URLSearchParams({ sort: "alphabetical" });
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByRole("button", { name: "Sort National" }));

    await waitFor(() => {
      // When national is selected, sort param is dropped from the URL.
      expect(mockReplace).toHaveBeenCalledWith(
        expect.not.stringContaining("sort="),
        expect.any(Object),
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Tests - search debounce race & unmount cleanup (#2345)
// ---------------------------------------------------------------------------

describe("PokedexFiltered - search debounce safety (#2345)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.useFakeTimers();
    mockSearchParams.value = new URLSearchParams();
    mockFlags.pretendAllMastered = false;
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("cancels pending debounce and keeps both query and type when a type filter is toggled within 150 ms", () => {
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    // Open filter panel and type into the search box.
    act(() => {
      screen.getByRole("button", { name: /Filters/i }).click();
    });
    const input = screen.getByLabelText("filter-query") as HTMLInputElement;
    act(() => {
      fireEvent.change(input, { target: { value: "bul" } });
    });

    // Within 150 ms, toggle Fire type.
    act(() => {
      vi.advanceTimersByTime(50);
      screen.getByRole("button", { name: "Toggle Fire" }).click();
    });

    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&type=fire", { scroll: false });

    // Advance well past 150 ms: no stale timer may overwrite type=fire.
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Gen 1", "/pokedex?q=bul&gen=1"],
    ["Has Forms", "/pokedex?q=bul&forms=1"],
    ["Mastered", "/pokedex?q=bul&mastery=mastered"],
    ["Sort Alphabetical", "/pokedex?q=bul&sort=alphabetical"],
  ] as const)(
    "cancels pending debounce and preserves query when %s is clicked within 150 ms",
    (buttonName, expectedUrl) => {
      renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

      act(() => {
        screen.getByRole("button", { name: /Filters/i }).click();
      });
      const input = screen.getByLabelText("filter-query") as HTMLInputElement;
      act(() => {
        fireEvent.change(input, { target: { value: "bul" } });
        vi.advanceTimersByTime(50);
        screen.getByRole("button", { name: buttonName }).click();
      });

      expect(mockReplace).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenLastCalledWith(expectedUrl, { scroll: false });

      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(mockReplace).toHaveBeenCalledTimes(1);
    },
  );

  it("does not call router.replace after unmounting within the 150 ms debounce window", () => {
    const { unmount } = renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    act(() => {
      screen.getByRole("button", { name: /Filters/i }).click();
    });
    const input = screen.getByLabelText("filter-query") as HTMLInputElement;
    act(() => {
      fireEvent.change(input, { target: { value: "bul" } });
      vi.advanceTimersByTime(50);
    });

    // Leave the page before the debounce fires.
    unmount();

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("ignores a delayed stale router rerender (q=b) after Fire is selected and preserves type=fire on the next debounce", () => {
    const { rerender } = renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    act(() => {
      screen.getByRole("button", { name: /Filters/i }).click();
    });
    const input = screen.getByLabelText("filter-query") as HTMLInputElement;

    // 1. Type "b" and let debounce fire (router has not rerendered yet).
    act(() => {
      fireEvent.change(input, { target: { value: "b" } });
      vi.advanceTimersByTime(150);
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=b", { scroll: false });

    // 2. Before q=b echoes, type "bu", select Fire, then type "bul".
    act(() => {
      fireEvent.change(input, { target: { value: "bu" } });
      screen.getByRole("button", { name: "Toggle Fire" }).click();
      fireEvent.change(input, { target: { value: "bul" } });
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bu&type=fire", { scroll: false });

    // 3. Delayed router finally delivers the stale q=b URL before "bul" debounce fires.
    setSearchParams({ q: "b" });
    rerender(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    // 4. Advance past debounce: emitted URL must keep type=fire alongside q=bul.
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&type=fire", { scroll: false });
  });

  it("still applies genuine external URL changes after self-navigations settle", () => {
    const { rerender } = renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    act(() => {
      screen.getByRole("button", { name: /Filters/i }).click();
    });
    const input = screen.getByLabelText("filter-query") as HTMLInputElement;

    // Type "b", debounce fires, and its own echo arrives cleanly.
    act(() => {
      fireEvent.change(input, { target: { value: "b" } });
      vi.advanceTimersByTime(150);
    });
    setSearchParams({ q: "b" });
    rerender(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    // Genuine external navigation (e.g. external link / browser back to gen=2).
    setSearchParams({ gen: "2" });
    rerender(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    act(() => {
      fireEvent.change(input, { target: { value: "bul" } });
      vi.advanceTimersByTime(150);
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&gen=2", { scroll: false });
  });

  it("ignores delayed stale q=b echo even after sticky localStorage sort changed to alphabetical", () => {
    const { rerender } = renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    act(() => {
      screen.getByRole("button", { name: /Filters/i }).click();
    });
    const input = screen.getByLabelText("filter-query") as HTMLInputElement;

    act(() => {
      fireEvent.change(input, { target: { value: "b" } });
      vi.advanceTimersByTime(150);
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=b", { scroll: false });

    act(() => {
      fireEvent.change(input, { target: { value: "bu" } });
      screen.getByRole("button", { name: "Toggle Fire" }).click();
      screen.getByRole("button", { name: "Sort Alphabetical" }).click();
      fireEvent.change(input, { target: { value: "bul" } });
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bu&type=fire&sort=alphabetical", {
      scroll: false,
    });

    // Delayed q=b arrives with no sort param while localStorage holds "alphabetical".
    setSearchParams({ q: "b" });
    rerender(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&type=fire&sort=alphabetical", {
      scroll: false,
    });
  });

  function setupOpenPanel() {
    const view = renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    act(() => {
      screen.getByRole("button", { name: /Filters/i }).click();
    });
    const input = screen.getByLabelText("filter-query") as HTMLInputElement;
    const clickButtons = (...names: string[]) => {
      act(() => {
        for (const name of names) {
          screen.getByRole("button", { name }).click();
        }
      });
    };
    const deliverParams = (params: Record<string, string>) => {
      setSearchParams(params);
      view.rerender(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    };
    const typeAndDebounce = (value: string) => {
      act(() => {
        fireEvent.change(input, { target: { value } });
        vi.advanceTimersByTime(150);
      });
    };
    return { clickButtons, deliverParams, typeAndDebounce };
  }

  it("serialises repeated gen 1 -> 2 -> 1 writes, settles cleanly, and applies a subsequent genuine Back to gen=2", () => {
    const { clickButtons, deliverParams, typeAndDebounce } = setupOpenPanel();

    // Rapidly click Gen 1, Gen 2, Gen 1 before router rerenders: the duplicate
    // gen=1 is serialised rather than enqueuing an ambiguous duplicate write.
    clickButtons("Gen 1", "Gen 2", "Gen 1");
    expect(mockReplace).toHaveBeenCalledTimes(2);
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?gen=2", { scroll: false });

    // Router coalesces [1, 2] to gen=2 -> flushes deferred /pokedex?gen=1.
    deliverParams({ gen: "2" });
    expect(mockReplace).toHaveBeenCalledTimes(3);
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?gen=1", { scroll: false });

    // Router delivers flushed gen=1 -> settled cleanly; genuine Back to gen=2 MUST apply.
    deliverParams({ gen: "1" });
    deliverParams({ gen: "2" });
    typeAndDebounce("bul");
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&gen=2", { scroll: false });
  });

  it("preserves type=fire when gen 1 -> 2 -> 1 delivers the first 1 before Fire is toggled and delayed 2 arrives", () => {
    const { clickButtons, deliverParams, typeAndDebounce } = setupOpenPanel();

    clickButtons("Gen 1", "Gen 2", "Gen 1");
    deliverParams({ gen: "1" });
    clickButtons("Toggle Fire");
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?type=fire&gen=1", { scroll: false });

    // Delayed gen=2 echo arrives and must not clobber type=fire.
    deliverParams({ gen: "2" });
    typeAndDebounce("bul");
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&type=fire&gen=1", { scroll: false });
  });

  it("preserves type=fire when gen 1 -> 2 -> 1 -> 2 skips the first 1 and Fire is toggled after the first 2", () => {
    const { clickButtons, deliverParams, typeAndDebounce } = setupOpenPanel();

    clickButtons("Gen 1", "Gen 2", "Gen 1", "Gen 2");
    expect(mockReplace).toHaveBeenCalledTimes(2);

    // Router skips gen=1 and delivers gen=2, then user toggles Fire and types "bul".
    deliverParams({ gen: "2" });
    clickButtons("Toggle Fire");
    typeAndDebounce("bul");
    expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&type=fire&gen=2", { scroll: false });
  });

  it("distinguishes browser Back to gen=1 during pending [gen=1, gen=2] from a self-echo so typing bul writes ?q=bul&gen=1", () => {
    const originalUrl = window.location.href;
    try {
      const { clickButtons, deliverParams, typeAndDebounce } = setupOpenPanel();

      // Rapidly click Gen 1 then Gen 2 before either router.replace echoes.
      clickButtons("Gen 1", "Gen 2");
      expect(mockReplace).toHaveBeenCalledTimes(2);
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?gen=2", { scroll: false });

      // Browser Back restores /pokedex?gen=1 while [gen=1, gen=2] are pending.
      // Pass { __NA: true } so the test's URL setup mimics the browser's own
      // history traversal rather than an external JS replaceState call.
      window.history.replaceState({ __NA: true }, "", "/pokedex?gen=1");
      act(() => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      // Immediately typing before useSearchParams commits must already see gen=1
      // (proving handlePopState dispatched isRestore: true rather than consuming gen=1 as an echo).
      typeAndDebounce("b");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=b&gen=1", { scroll: false });

      // Router delivers gen=1 after Back, then typing "bul" must still commit gen=1.
      deliverParams({ gen: "1" });
      typeAndDebounce("bul");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&gen=1", { scroll: false });
    } finally {
      window.history.replaceState({ __NA: true }, "", originalUrl);
    }
  });

  it("handles browser Back to the already-committed gen=1 and explicit sort when a pending gen=2 was cancelled", () => {
    const originalUrl = window.location.href;
    try {
      setSearchParams({ gen: "1", sort: "alphabetical" });
      window.history.replaceState({ __NA: true }, "", "/pokedex?gen=1&sort=alphabetical");
      const { clickButtons, typeAndDebounce } = setupOpenPanel();

      // Click Gen 2 (in flight; useSearchParams still holds gen=1&sort=alphabetical), then Back.
      clickButtons("Gen 2");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?gen=2&sort=alphabetical", {
        scroll: false,
      });

      window.history.replaceState({ __NA: true }, "", "/pokedex?gen=1&sort=alphabetical");
      act(() => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      // Even without a searchParams change rerender, typing "bul" must commit gen=1&sort=alphabetical.
      typeAndDebounce("bul");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&gen=1&sort=alphabetical", {
        scroll: false,
      });
    } finally {
      window.history.replaceState({ __NA: true }, "", originalUrl);
    }
  });

  it("distinguishes non-popstate history.pushState(null, '', '/pokedex?gen=1') during pending [gen=1, gen=2] from a self-echo so typing bul writes ?q=bul&gen=1", () => {
    const originalUrl = window.location.href;
    try {
      const { clickButtons, deliverParams, typeAndDebounce } = setupOpenPanel();

      // Rapidly click Gen 1 then Gen 2 before either router.replace echoes.
      clickButtons("Gen 1", "Gen 2");
      expect(mockReplace).toHaveBeenCalledTimes(2);
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?gen=2", { scroll: false });

      // External history.pushState(null, "", "/pokedex?gen=1") (no popstate event!).
      act(() => {
        window.history.pushState(null, "", "/pokedex?gen=1");
      });
      deliverParams({ gen: "1" });

      // Typing "bul" must write ?q=bul&gen=1, NOT the cancelled gen=2.
      typeAndDebounce("bul");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&gen=1", { scroll: false });
    } finally {
      window.history.replaceState({ __NA: true }, "", originalUrl);
    }
  });

  it("distinguishes external history.replaceState(null, '', '/pokedex?gen=1') from Next.js internal replaceState({ __NA: true }) echoes during pending [gen=1, gen=2]", () => {
    const originalUrl = window.location.href;
    try {
      const { clickButtons, deliverParams, typeAndDebounce } = setupOpenPanel();

      // 1. Next.js internal replaceState({ __NA: true }) for delayed gen=1 echo must NOT overwrite gen=2.
      clickButtons("Gen 1", "Gen 2");
      act(() => {
        window.history.replaceState({ __NA: true }, "", "/pokedex?gen=1");
      });
      deliverParams({ gen: "1" });
      typeAndDebounce("b");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=b&gen=2", { scroll: false });

      // 2. External history.replaceState(null, "", "/pokedex?gen=1") while [gen=1, gen=2] are pending
      //    must clear cancelled gen=2 and commit gen=1.
      clickButtons("Gen 1", "Gen 2");
      act(() => {
        window.history.replaceState(null, "", "/pokedex?gen=1");
      });
      deliverParams({ gen: "1" });
      typeAndDebounce("bul");
      expect(mockReplace).toHaveBeenLastCalledWith("/pokedex?q=bul&gen=1", { scroll: false });
    } finally {
      window.history.replaceState({ __NA: true }, "", originalUrl);
    }
  });
});

// ---------------------------------------------------------------------------
// Tests - sort state passed to FilterBar
// ---------------------------------------------------------------------------

describe("PokedexFiltered - sort state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams.value = new URLSearchParams();
    mockFlags.pretendAllMastered = false;
  });

  it("passes sort=national to FilterBar when no sort param in URL", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    expect(screen.getByTestId("filter-bar")).toHaveAttribute("data-sort", "national");
  });

  it("passes sort=alphabetical to FilterBar when sort=alphabetical in URL", async () => {
    mockSearchParams.value = new URLSearchParams({ sort: "alphabetical" });
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    expect(screen.getByTestId("filter-bar")).toHaveAttribute("data-sort", "alphabetical");
  });

  it("passes sort=closest-to-mastery to FilterBar when sort=closest-to-mastery in URL", async () => {
    mockSearchParams.value = new URLSearchParams({ sort: "closest-to-mastery" });
    const user = userEvent.setup();
    renderWithIntl(<PokedexFiltered enrichedPokemon={SAMPLE} />);

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    expect(screen.getByTestId("filter-bar")).toHaveAttribute("data-sort", "closest-to-mastery");
  });
});

// ---------------------------------------------------------------------------
// Tests - Japanese locale chrome (#1369)
// ---------------------------------------------------------------------------

describe("PokedexFiltered - Japanese locale", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams.value = new URLSearchParams();
    mockFlags.pretendAllMastered = false;
  });

  it("renders the Filters toggle button in Japanese", () => {
    renderJa(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    // messages/ja.json pokedex.filters = "フィルター"
    expect(screen.getByRole("button", { name: /フィルター/i })).toBeInTheDocument();
  });

  it("renders the activeFilters badge using simple {count} substitution in Japanese (count=1)", () => {
    // ja.json uses simple substitution: "{count}件のフィルター適用中" - no plural form.
    // This verifies the Japanese ICU format produces the correct label for count=1,
    // where English would use the singular plural branch ("1 active filter").
    setSearchParams({ gen: "1" });
    renderJa(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("1件のフィルター適用中")).toBeInTheDocument();
  });

  it("renders the activeFilters badge using simple {count} substitution in Japanese (count=2)", () => {
    // Verifies count=2 also substitutes correctly with no plural distinction in Japanese.
    setSearchParams({ gen: "1", type: "fire" });
    renderJa(<PokedexFiltered enrichedPokemon={SAMPLE} />);
    expect(screen.getByLabelText("2件のフィルター適用中")).toBeInTheDocument();
  });
});
