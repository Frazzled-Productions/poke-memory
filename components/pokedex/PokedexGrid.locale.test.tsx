/**
 * Component tests for PokedexGrid locale-name rendering.
 *
 * Verifies that when `localeNames` is supplied, cells display the resolved
 * locale name with a `lang` attribute, and fall back to the English name when
 * no override is present.
 */

import { describe, it, expect, vi } from "vitest";
import {
  renderWithIntl,
  renderJa,
  screen,
} from "@/components/test-utils/renderWithIntl";
import type { PokemonCellData } from "@/lib/pokemon/filter";
import type { LocaleNameOverride } from "@/components/pokedex/PokedexGrid";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("next/link", () => ({
  default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({ flags: { pretendAllMastered: false } }),
}));

// ---------------------------------------------------------------------------
// Fixtures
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
    cardClass: "learning",
    ...overrides,
  };
}

const BULBASAUR = makeCell({ id: 1, name: "Bulbasaur", cardClass: "learning" });

// Import after mocks are registered.
import PokedexGrid from "@/components/pokedex/PokedexGrid";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PokedexGrid - locale name rendering", () => {
  it("renders the English name when no localeNames map is supplied", () => {
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    expect(screen.getByText("Bulbasaur")).toBeInTheDocument();
  });

  it("renders the locale name when a matching localeNames override exists", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "フシギダネ", lang: "ja" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    expect(screen.getByText("フシギダネ")).toBeInTheDocument();
    expect(screen.queryByText("Bulbasaur")).not.toBeInTheDocument();
  });

  it("applies the lang attribute to the visible name span when a locale override is present", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "フシギダネ", lang: "ja" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    const nameSpan = screen.getByText("フシギダネ");
    expect(nameSpan).toHaveAttribute("lang", "ja");
  });

  it("does not apply a lang attribute when no locale override is present", () => {
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    const nameSpan = screen.getByText("Bulbasaur");
    // lang attribute should be absent (not set to anything) for English names.
    expect(nameSpan).not.toHaveAttribute("lang");
  });

  it("uses the English name in the aria-label link when no locale override is present", () => {
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    // Non-locked cell: aria-label is the display name plus status.
    expect(screen.getByRole("link", { name: "Bulbasaur, learning" })).toBeInTheDocument();
  });

  it("uses the locale name in the aria-label link when a locale override is present", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "フシギダネ", lang: "ja" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    expect(screen.getByRole("link", { name: "フシギダネ, learning" })).toBeInTheDocument();
  });

  it("falls back to the English name when localeNames map has no entry for this species", () => {
    // Provide a map that has an entry for speciesId 99, not for 1.
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [99, { name: "Unrelated", lang: "ja" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    expect(screen.getByText("Bulbasaur")).toBeInTheDocument();
  });

  // ─── Simplified Chinese (zh-Hans) ──────────────────────────────────────────

  it("renders the Simplified Chinese name when zh-Hans locale override is present", () => {
    // Bulbasaur in zh-Hans: 妙蛙种子
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙种子", lang: "zh-Hans" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    expect(screen.getByText("妙蛙种子")).toBeInTheDocument();
    expect(screen.queryByText("Bulbasaur")).not.toBeInTheDocument();
  });

  it("applies lang=zh-Hans to the name span when a zh-Hans override is present", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙种子", lang: "zh-Hans" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    const nameSpan = screen.getByText("妙蛙种子");
    expect(nameSpan).toHaveAttribute("lang", "zh-Hans");
  });

  // ─── Traditional Chinese (zh-Hant) ─────────────────────────────────────────

  it("renders the Traditional Chinese name when zh-Hant locale override is present", () => {
    // Bulbasaur in zh-Hant: 妙蛙種子 (different final character from zh-Hans 种子 vs 種子)
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙種子", lang: "zh-Hant" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    expect(screen.getByText("妙蛙種子")).toBeInTheDocument();
    expect(screen.queryByText("Bulbasaur")).not.toBeInTheDocument();
  });

  it("applies lang=zh-Hant to the name span when a zh-Hant override is present", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙種子", lang: "zh-Hant" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    const nameSpan = screen.getByText("妙蛙種子");
    expect(nameSpan).toHaveAttribute("lang", "zh-Hant");
  });

  it("distinguishes zh-Hans from zh-Hant by final character (种子 vs 種子)", () => {
    // This test exists to ensure the two locales are genuinely distinct - a
    // renderer that collapses them would fail here.
    const hansMap: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙种子", lang: "zh-Hans" }],
    ]);
    const hantMap: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙種子", lang: "zh-Hant" }],
    ]);
    const { unmount } = renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={hansMap} />);
    expect(screen.getByText("妙蛙种子")).toHaveAttribute("lang", "zh-Hans");
    expect(screen.queryByText("妙蛙種子")).not.toBeInTheDocument();
    unmount();

    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={hantMap} />);
    expect(screen.getByText("妙蛙種子")).toHaveAttribute("lang", "zh-Hant");
    expect(screen.queryByText("妙蛙种子")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// WebP src + srcSet assertion - locale matrix (#1740, #1787)
// The grid renders the 64 px WebP src for every tile, plus a DPR-aware
// srcSet with 2x (120 px) and 3x (192 px) variants so retina screens receive
// a sharp source (#1787). Verified for all four supported locales.
// ---------------------------------------------------------------------------

describe("PokedexGrid - WebP sprite src+srcSet across all locales (#1740 #1787)", () => {
  const EXPECTED_SRC = "/sprites/pokemon/webp/1/64.webp";
  const EXPECTED_SRCSET_2X = "/sprites/pokemon/webp/1/120.webp 2x";
  const EXPECTED_SRCSET_3X = "/sprites/pokemon/webp/1/192.webp 3x";

  function assertSpriteAttributes(img: Element | null) {
    expect(img).not.toBeNull();
    expect(img!.getAttribute("srcset")).toContain(EXPECTED_SRCSET_2X);
    expect(img!.getAttribute("srcset")).toContain(EXPECTED_SRCSET_3X);
  }

  it("renders the 64 px WebP src with DPR srcSet in English (en)", () => {
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    const img = document.querySelector(`img[src="${EXPECTED_SRC}"]`);
    assertSpriteAttributes(img);
  });

  it("renders the 64 px WebP src with DPR srcSet with a Japanese locale override", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "フシギダネ", lang: "ja" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    const img = document.querySelector(`img[src="${EXPECTED_SRC}"]`);
    assertSpriteAttributes(img);
  });

  it("renders the 64 px WebP src with DPR srcSet with a Simplified Chinese locale override", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙种子", lang: "zh-Hans" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    const img = document.querySelector(`img[src="${EXPECTED_SRC}"]`);
    assertSpriteAttributes(img);
  });

  it("renders the 64 px WebP src with DPR srcSet with a Traditional Chinese locale override", () => {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name: "妙蛙種子", lang: "zh-Hant" }],
    ]);
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} localeNames={localeNames} />);
    const img = document.querySelector(`img[src="${EXPECTED_SRC}"]`);
    assertSpriteAttributes(img);
  });

  it("does NOT render a raw PNG src for any tile", () => {
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    const pngImg = document.querySelector('img[src$=".png"]');
    expect(pngImg).toBeNull();
  });

  it("srcSet contains the 1x 64 px descriptor in all locales", () => {
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    const img = document.querySelector(`img[src="${EXPECTED_SRC}"]`);
    expect(img!.getAttribute("srcset")).toContain("/sprites/pokemon/webp/1/64.webp 1x");
  });
});

// ---------------------------------------------------------------------------
// masteryCount label locale coverage (#1393)
// ---------------------------------------------------------------------------

describe("PokedexGrid - masteryCount label locale coverage (#1393)", () => {
  it("renders the English mastery count label in en locale", () => {
    // BULBASAUR has cardClass: 'learning', so mastered=0, total=1
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR]} />);
    // pokedex.masteryCount = "{mastered} / {total} mastered" → "0 / 1 mastered"
    expect(screen.getByText(/0 \/ 1 mastered/)).toBeInTheDocument();
  });

  it("renders the Japanese mastery count label in ja locale", () => {
    renderJa(<PokedexGrid pokemon={[BULBASAUR]} />);
    // ja pokedex.masteryCount = "{mastered} / {total} 習得済み" → "0 / 1 習得済み"
    expect(screen.getByText(/0 \/ 1 習得済み/)).toBeInTheDocument();
  });
});

// ─── Heart badge (#2187) ─────────────────────────────────────────────────────

describe("PokedexGrid - heart badge (#2187)", () => {
  const SNORLAX = makeCell({ id: 143, name: "Snorlax", cardClass: "mastered" });
  const BADGE: Record<string, string> = {
    en: "Hearted",
    ja: "ハートつき",
    "zh-Hans": "已点亮爱心",
    "zh-Hant": "已點亮愛心",
  };

  for (const locale of ["en", "ja", "zh-Hans", "zh-Hant"] as const) {
    it(`Heart and un-heart: a hearted species shows a heart, others do not (${locale})`, async () => {
      const { saveSettings, DEFAULT_SETTINGS } = await import("@/lib/settings/persistence");
      saveSettings({ ...DEFAULT_SETTINGS, heartedSpeciesIds: [143] });
      renderWithIntl(<PokedexGrid pokemon={[BULBASAUR, SNORLAX]} />, { locale });
      const badges = await screen.findAllByRole("img", { name: BADGE[locale] });
      expect(badges).toHaveLength(1);
      expect(badges[0].closest("a")).toHaveAttribute("href", "/pokedex/143");
      window.localStorage.clear();
    });
  }

  it("the favourite always shows a heart", async () => {
    const { saveSettings, DEFAULT_SETTINGS } = await import("@/lib/settings/persistence");
    saveSettings({ ...DEFAULT_SETTINGS, favouritePokemonId: 1, heartedSpeciesIds: [] });
    renderWithIntl(<PokedexGrid pokemon={[BULBASAUR, SNORLAX]} />);
    const badges = await screen.findAllByRole("img", { name: "Hearted" });
    expect(badges).toHaveLength(1);
    expect(badges[0].closest("a")).toHaveAttribute("href", "/pokedex/1");
    window.localStorage.clear();
  });
});

// ─── Tile accessible names per class and locale (#2297) ─────────────────────

describe("PokedexGrid - tile accessible names (#2297)", () => {
  const CASES = [
    ["en", "Bulbasaur", "Pokémon #001, locked", "Bulbasaur, learning", "Bulbasaur, mastered"],
    ["ja", "フシギダネ", "Pokémon #001、ロック中", "フシギダネ、学習中", "フシギダネ、習得済み"],
    ["zh-Hans", "妙蛙种子", "Pokémon #001，已锁定", "妙蛙种子，学习中", "妙蛙种子，已掌握"],
    ["zh-Hant", "妙蛙種子", "Pokémon #001，已鎖定", "妙蛙種子，學習中", "妙蛙種子，已掌握"],
  ] as const;

  for (const [locale, name, locked, learning, mastered] of CASES) {
    const localeNames: ReadonlyMap<number, LocaleNameOverride> = new Map([
      [1, { name, lang: locale }],
    ]);
    const renderCell = (cardClass: "locked" | "learning" | "mastered") =>
      renderWithIntl(
        <PokedexGrid
          pokemon={[{ ...BULBASAUR, cardClass }]}
          localeNames={locale === "en" ? undefined : localeNames}
        />,
        { locale },
      );

    it(`locked tile exposes no species name anywhere (${locale})`, () => {
      const { container } = renderCell("locked");
      expect(screen.getByRole("link", { name: locked })).toBeInTheDocument();
      // Text, alt and aria-label all live in the markup.
      expect(container.innerHTML).not.toContain(name);
      expect(container.innerHTML).not.toContain("Bulbasaur");
    });

    it(`learning and mastered tiles include the status (${locale})`, () => {
      const { unmount } = renderCell("learning");
      expect(screen.getByRole("link", { name: learning })).toBeInTheDocument();
      unmount();
      renderCell("mastered");
      expect(screen.getByRole("link", { name: mastered })).toBeInTheDocument();
    });
  }

  it("inverts the locked silhouette in dark mode and rings the focused link", () => {
    renderWithIntl(<PokedexGrid pokemon={[{ ...BULBASAUR, cardClass: "locked" }]} />);
    expect(screen.getByRole("img", { name: "#001 (locked)" })).toHaveClass(
      "brightness-0",
      "dark:invert",
      "dark:opacity-25",
    );
    expect(screen.getByRole("link")).toHaveClass("focus-visible:ring-2");
  });
});
