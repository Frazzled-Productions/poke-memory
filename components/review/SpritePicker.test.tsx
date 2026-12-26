import { renderWithIntl, screen, act, fireEvent } from "@/components/test-utils/renderWithIntl";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SpritePicker, fisherYatesShuffle, resolveReverseFeedbackDelayMs } from "@/components/review/SpritePicker";
import type { SeedPokemon } from "@/lib/pokemon/seed";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}));

vi.mock("@/lib/audio/tts", () => ({
  speakName: vi.fn(),
}));

// Return the English name synchronously so tests are deterministic and do not
// depend on localStorage or the locale sidecar being loaded.
vi.mock("@/lib/i18n/useLocalePokemonName", () => ({
  useLocalePokemonName: (_id: number | undefined, englishName: string) => ({
    name: englishName,
    transliteration: null,
  }),
}));

const { mockPlayCry } = vi.hoisted(() => ({ mockPlayCry: vi.fn() }));

vi.mock("@/lib/audio/cry", () => ({ playCry: mockPlayCry }));

// SpritePicker calls loadSettings() at tap time to resolve the feedback delay.
// Default the mock to "default" so existing timer-based assertions remain valid
// (they were written for 600/1200 ms, which is the "default" mapping).
vi.mock("@/lib/settings/persistence", () => ({
  loadSettings: vi.fn(() => ({ reverseFeedbackDelay: "default" })),
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makePokemon(overrides: Partial<SeedPokemon> & Pick<SeedPokemon, "id" | "name">): SeedPokemon {
  return {
    speciesId: overrides.id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: overrides.name,
    spriteUrl: `/sprites/${overrides.name.toLowerCase()}.png`,
    types: ["normal"],
    stats: { hp: 50, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50 },
    flavorText: "A test Pokémon.",
    flavorTexts: ["A test Pokémon."],
    evolutionChain: [],
    height: null,
    weight: null,
    baseExperience: null,
    genus: null,
    generation: null,
    captureRate: null,
    baseHappiness: null,
    growthRate: null,
    habitat: null,
    genderRate: null,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    ...overrides,
  };
}

const TARGET = makePokemon({ id: 1, name: "Bulbasaur" });
const DISTRACTOR_A = makePokemon({ id: 2, name: "Ivysaur" });
const DISTRACTOR_B = makePokemon({ id: 3, name: "Venusaur" });
const DISTRACTOR_C = makePokemon({ id: 4, name: "Charmander" });

const DISTRACTORS = [DISTRACTOR_A, DISTRACTOR_B, DISTRACTOR_C] as const;

// ---------------------------------------------------------------------------
// fisherYatesShuffle - unit tests
// ---------------------------------------------------------------------------

describe("fisherYatesShuffle", () => {
  it("returns an array of the same length as the input", () => {
    const input = [1, 2, 3, 4];
    const result = fisherYatesShuffle(input);
    expect(result).toHaveLength(input.length);
  });

  it("contains all the same elements as the input", () => {
    const input = [1, 2, 3, 4];
    const result = fisherYatesShuffle(input);
    expect(result.sort()).toEqual([...input].sort());
  });

  it("does not mutate the original array", () => {
    const input = [1, 2, 3, 4];
    const original = [...input];
    fisherYatesShuffle(input);
    expect(input).toEqual(original);
  });

  it("produces at least one distinct ordering across 20 independent calls", () => {
    // Statistical test: with 4 elements there are 24 possible orderings.
    // The probability that 20 independent shuffles all produce the same
    // ordering is (1/24)^19 ≈ 10^-26 - effectively impossible with real randomness.
    const input = [1, 2, 3, 4];
    const first = fisherYatesShuffle(input).join(",");
    const allSame = Array.from({ length: 19 }, () =>
      fisherYatesShuffle(input).join(","),
    ).every((order) => order === first);
    expect(allSame).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SpritePicker - component tests
// ---------------------------------------------------------------------------

describe("SpritePicker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders 4 option buttons with correct aria-labels", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );

    // All 4 Pokémon should be present as accessible buttons.
    expect(screen.getByRole("button", { name: "Bulbasaur" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ivysaur" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Venusaur" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Charmander" })).toBeInTheDocument();
  });

  it("shows the target Pokémon name as the prompt heading", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );
    // The target name appears in a <p> prompt and also as sr-only spans inside
    // each button; use getAllByText and assert at least one match.
    const matches = screen.getAllByText("Bulbasaur");
    expect(matches.length).toBeGreaterThan(0);
  });

  it("produces different option orderings across multiple mounts with the same props", () => {
    // Run 20 mounts and record the rendered button order each time.
    // At least one must differ, proving the shuffle is not deterministic (#496).
    // Each mount is wrapped in its own container to avoid DOM conflicts.
    const orders: string[] = [];

    for (let i = 0; i < 20; i++) {
      const { container, unmount } = renderWithIntl(
        <SpritePicker
          targetPokemon={TARGET}
          distractors={DISTRACTORS}
          onGrade={vi.fn()}
        />,
      );
      const buttons = Array.from(container.querySelectorAll("button[aria-label]"))
        .filter((btn) => {
          const label = btn.getAttribute("aria-label") ?? "";
          return ["Bulbasaur", "Ivysaur", "Venusaur", "Charmander"].includes(label);
        })
        .map((btn) => btn.getAttribute("aria-label") ?? "");
      orders.push(buttons.join(","));
      unmount();
    }

    const first = orders[0];
    const allSame = orders.every((o) => o === first);
    expect(allSame).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SpritePicker - playCryOnAnswer tests (#707)
// ---------------------------------------------------------------------------

describe("SpritePicker playCryOnAnswer", () => {
  const TARGET_WITH_CRY = makePokemon({ id: 1, name: "Bulbasaur", cryUrl: "https://example.com/bulbasaur.ogg" });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("plays the cry (volume 0.6) on a correct pick when playCryOnAnswer is true", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
        playCryOnAnswer={true}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    expect(mockPlayCry).toHaveBeenCalledOnce();
    // speakNameOnAnswer is false (not passed), so speakAfterCry callback is undefined.
    expect(mockPlayCry).toHaveBeenCalledWith("https://example.com/bulbasaur.ogg", 0.6, undefined);
  });

  it("plays the cry on an incorrect pick when playCryOnAnswer is true", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
        playCryOnAnswer={true}
      />,
    );

    const incorrectTile = screen.getByRole("button", { name: "Ivysaur" });
    act(() => { fireEvent.click(incorrectTile); });

    expect(mockPlayCry).toHaveBeenCalledOnce();
    // speakNameOnAnswer is false (not passed), so speakAfterCry callback is undefined.
    expect(mockPlayCry).toHaveBeenCalledWith("https://example.com/bulbasaur.ogg", 0.6, undefined);
  });

  it("does NOT play the cry when playCryOnAnswer is false", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
        playCryOnAnswer={false}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    expect(mockPlayCry).not.toHaveBeenCalled();
  });

  it("does NOT play the cry when playCryOnAnswer is omitted (default false)", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    expect(mockPlayCry).not.toHaveBeenCalled();
  });

  it("skips cry silently when the target's cryUrl is null, even when playCryOnAnswer is true", () => {
    // TARGET has cryUrl: null (the default in makePokemon).
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
        playCryOnAnswer={true}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    // playCry is still called - with null - so the audio module handles the
    // null case itself (as it does on flip cards). No throw is expected.
    // speakNameOnAnswer is false (not passed), so speakAfterCry callback is undefined.
    expect(mockPlayCry).toHaveBeenCalledOnce();
    expect(mockPlayCry).toHaveBeenCalledWith(null, 0.6, undefined);
  });
});

// ---------------------------------------------------------------------------
// SpritePicker - speakNameOnAnswer tests (#731)
// ---------------------------------------------------------------------------

import { speakName as mockSpeakName } from "@/lib/audio/tts";

describe("SpritePicker speakNameOnAnswer", () => {
  const TARGET_WITH_CRY = makePokemon({ id: 1, name: "Bulbasaur", cryUrl: "https://example.com/bulbasaur.ogg" });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("calls speakName directly when speakNameOnAnswer is true and playCryOnAnswer is false", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
        playCryOnAnswer={false}
        speakNameOnAnswer={true}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    expect(mockPlayCry).not.toHaveBeenCalled();
    expect(mockSpeakName).toHaveBeenCalledOnce();
    expect(mockSpeakName).toHaveBeenCalledWith("Bulbasaur", 1);
  });

  it("chains speakName after cry when both speakNameOnAnswer and playCryOnAnswer are true", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
        playCryOnAnswer={true}
        speakNameOnAnswer={true}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    // playCry is called with a speakAfterCry callback (not undefined).
    expect(mockPlayCry).toHaveBeenCalledOnce();
    const [, , callbackArg] = (mockPlayCry as ReturnType<typeof vi.fn>).mock.calls[0] as [string, number, (() => void) | undefined];
    expect(typeof callbackArg).toBe("function");

    // speakName is NOT called directly - it fires via the callback.
    expect(mockSpeakName).not.toHaveBeenCalled();

    // Simulating the onEnded callback fires speakName.
    act(() => { callbackArg?.(); });
    expect(mockSpeakName).toHaveBeenCalledOnce();
    expect(mockSpeakName).toHaveBeenCalledWith("Bulbasaur", 1);
  });

  it("does NOT call speakName when speakNameOnAnswer is false (default)", () => {
    renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET_WITH_CRY}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );

    const correctTile = screen.getByRole("button", { name: "Bulbasaur" });
    act(() => { fireEvent.click(correctTile); });

    expect(mockSpeakName).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// resolveReverseFeedbackDelayMs - unit tests (#1200)
// ---------------------------------------------------------------------------

describe("resolveReverseFeedbackDelayMs", () => {
  it('returns 0/0 for "off"', () => {
    expect(resolveReverseFeedbackDelayMs("off")).toEqual({ correctMs: 0, incorrectMs: 0 });
  });

  it('returns 250/500 for "fast"', () => {
    expect(resolveReverseFeedbackDelayMs("fast")).toEqual({ correctMs: 250, incorrectMs: 500 });
  });

  it('returns 600/1200 for "default"', () => {
    expect(resolveReverseFeedbackDelayMs("default")).toEqual({ correctMs: 600, incorrectMs: 1200 });
  });

  it("returns the default mapping for undefined (in-flight settings blobs without the field)", () => {
    expect(resolveReverseFeedbackDelayMs(undefined)).toEqual({ correctMs: 600, incorrectMs: 1200 });
  });
});

// ---------------------------------------------------------------------------
// SpritePicker - locale-aware name display (#1260 followup)
// ---------------------------------------------------------------------------

describe("SpritePicker - locale-aware names", () => {
  it("shows the locale-resolved target name in the prompt heading", async () => {
    vi.resetModules();
    vi.doMock("@/lib/i18n/useLocalePokemonName", () => ({
      useLocalePokemonName: (id: number | undefined, _english: string) => ({
        name: id === 1 ? "フシギダネ" : "MISS",
        transliteration: null,
      }),
    }));
    const { SpritePicker: LocaleSpritePicker } = await import(
      "@/components/review/SpritePicker"
    );
    renderWithIntl(
      <LocaleSpritePicker
        targetPokemon={TARGET}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );
    // The locale-resolved name should appear in the prompt (it may also appear
    // in screen-reader-only text, so use getAllByText and assert at least one).
    expect(screen.getAllByText("フシギダネ").length).toBeGreaterThan(0);
    expect(screen.queryByText("Bulbasaur")).not.toBeInTheDocument();
  });

  it("shows the locale-resolved name in the grid tile aria-label", async () => {
    vi.resetModules();
    vi.doMock("@/lib/i18n/useLocalePokemonName", () => ({
      useLocalePokemonName: (id: number | undefined, _english: string) => ({
        name: id === 2 ? "フシギソウ" : _english,
        transliteration: null,
      }),
    }));
    const { SpritePicker: LocaleSpritePicker } = await import(
      "@/components/review/SpritePicker"
    );
    renderWithIntl(
      <LocaleSpritePicker
        targetPokemon={TARGET}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );
    // Distractor tile for id=2 should use the locale name.
    expect(screen.getByRole("button", { name: "フシギソウ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ivysaur" })).not.toBeInTheDocument();
  });
});

describe("SpritePicker - layout stability (zero CLS)", () => {
  it("locks explicit 2x2 grid tracks and square tile images before sprites load", () => {
    const { container } = renderWithIntl(
      <SpritePicker
        targetPokemon={TARGET}
        distractors={DISTRACTORS}
        onGrade={vi.fn()}
      />,
    );
    const grid = screen.getByRole("group", { name: /which pok/i });
    expect(grid.className).toContain("grid-cols-2");
    expect(grid.className).toContain("grid-rows-2");

    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(4);
    for (const img of imgs) {
      expect(img.className).toContain("aspect-square");
    }
  });
});
