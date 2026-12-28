"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  VERSION_GROUP_LABELS,
  versionGroupGeneration,
  compareVersionGroupSlugs,
} from "@/lib/pokemon/versionGroupLabels";
import { useSeed } from "@/lib/pokemon/SeedContext";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import { sectionLabel } from "@/lib/utils/class-names";

type Props = {
  /** Currently-selected version-group slugs. */
  selected: string[];
  /** Replace the selection with `next`. */
  onChange: (next: string[]) => void;
};

const GEN_LABELS: Record<number, string> = {
  0: "Other",
  1: "Generation I",
  2: "Generation II",
  3: "Generation III",
  4: "Generation IV",
  5: "Generation V",
  6: "Generation VI",
  7: "Generation VII",
  8: "Generation VIII",
  9: "Generation IX",
};

const UNSELECTED_PILL =
  "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900";
const SELECTED_ACCENT = "border-rose-500 bg-rose-500 text-white";
const PILL_BASE =
  "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] focus-visible:ring-offset-1";

/**
 * Version-group slugs present in the seed, grouped by generation number and
 * sorted for display.
 *
 * Generation 0 ("Other") is placed after all numbered generations so mainline
 * games appear first in the picker.
 */
function buildGroupedVersionGroups(seedPokemon: readonly SeedPokemon[]): [number, string[]][] {
  const seen = new Set<string>();
  for (const p of seedPokemon) {
    for (const vg of (p as { versionGroups?: string[] }).versionGroups ?? []) seen.add(vg);
  }
  const map = new Map<number, string[]>();
  for (const slug of [...seen].sort(compareVersionGroupSlugs)) {
    const gen = versionGroupGeneration(slug);
    if (!map.has(gen)) map.set(gen, []);
    map.get(gen)!.push(slug);
  }
  return [...map.entries()].sort((a, b) => {
    if (a[0] === 0) return 1;
    if (b[0] === 0) return -1;
    return a[0] - b[0];
  });
}

/**
 * Build a short label for the "Select all" / "Clear all" bulk-action button
 * in each generation group. Spelling out the game names avoids confusion with
 * the gens axis "Generation N" toggle, which filters by species introduction
 * generation rather than game appearance (#1110).
 *
 * Examples:
 *   Gen II  -> "Gold/Silver, Crystal"
 *   Gen III -> "Ruby/Sapphire, Emerald, FR/LG"
 *
 * Short names strip the "Pokémon " prefix and common suffixes so the label
 * stays readable at small size.
 */
function shortGameName(slug: string): string {
  const full = VERSION_GROUP_LABELS[slug] ?? slug;
  // Strip "Pokémon " prefix.
  let name = full.replace(/^Pok[eé]mon\s+/u, "");
  // Collapse "FireRed/LeafGreen" to "FR/LG" and similar.
  name = name
    .replace(/FireRed\/LeafGreen/, "FR/LG")
    .replace(/HeartGold\/SoulSilver/, "HG/SS")
    .replace(/Brilliant Diamond\/Shining Pearl/, "BD/SP")
    .replace(/Omega Ruby\/Alpha Sapphire/, "OR/AS")
    .replace(/Ultra Sun\/Ultra Moon/, "US/UM")
    .replace(/Let's Go Pikachu\/Eevee/, "Let's Go")
    .replace(/Black 2\/White 2/, "B2/W2")
    // DLC entries like "Sword/Shield: The Isle of Armor" → "Isle of Armor"
    .replace(/^(?:Sword\/Shield|Scarlet\/Violet):\s+(?:The\s+)?/, "");
  return name;
}

function genBulkLabel(slugs: string[]): string {
  return slugs.map(shortGameName).join(", ");
}

/**
 * Game / version-group scope picker (#1089). Renders a vertical list of
 * generations; each generation is a header followed by a wrap of game pills.
 *
 * Selection is multi-select. The header carries a "Select: <game names>" toggle
 * that adds / removes every game in that generation in one tap, so users can
 * pick a whole era (e.g. all Gen VIII games) without 5 individual taps.
 *
 * Bulk-action labels spell out actual game names rather than "Select all games
 * in Generation N" to avoid confusion with the gens-axis "Generation N" filter
 * in ScopeControl (#1110).
 */
export function GameScopePicker({ selected, onChange }: Props) {
  const tScope = useTranslations("practice.scope");
  const { seed } = useSeed();
  const seedPokemon = seed?.seedPokemon ?? [];
  const _groupedVersionGroups = useMemo(
    () => buildGroupedVersionGroups(seedPokemon),
    [seedPokemon],
  );
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  function toggleGame(slug: string): void {
    if (selectedSet.has(slug)) {
      onChange(selected.filter((s) => s !== slug));
    } else {
      onChange([...selected, slug]);
    }
  }

  function toggleGen(slugs: string[]): void {
    const allSelected = slugs.every((s) => selectedSet.has(s));
    if (allSelected) {
      // Remove every game in this generation.
      const toRemove = new Set(slugs);
      onChange(selected.filter((s) => !toRemove.has(s)));
    } else {
      // Add every game in this generation (preserving existing selection).
      const next = new Set(selected);
      for (const s of slugs) next.add(s);
      onChange([...next]);
    }
  }

  if (_groupedVersionGroups.length === 0) {
    return (
      <p className="text-xs text-zinc-400 dark:text-zinc-500">
        No games in the current seed.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {_groupedVersionGroups.map(([gen, slugs]) => {
        const allSelected = slugs.every((s) => selectedSet.has(s));
        const genName = GEN_LABELS[gen] ?? "Other";
        const bulkLabel = genBulkLabel(slugs);
        // aria-label spells out the action + game names to distinguish from the
        // gens-axis "Generation N" toggle in ScopeControl.
        const bulkAriaLabel = allSelected
          ? `Clear ${bulkLabel}`
          : `Select ${bulkLabel}`;
        return (
          <div key={gen}>
            <div className="flex items-center justify-between gap-2">
              <span className={sectionLabel}>
                {genName}
              </span>
              <button
                type="button"
                onClick={() => toggleGen(slugs)}
                className="rounded text-xs text-rose-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] dark:text-rose-300"
                aria-label={bulkAriaLabel}
              >
                {allSelected ? tScope("clearAll") : tScope("selectAll")}
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {slugs.map((slug) => {
                const isSelected = selectedSet.has(slug);
                const label = VERSION_GROUP_LABELS[slug] ?? slug;
                return (
                  <button
                    key={slug}
                    type="button"
                    onClick={() => toggleGame(slug)}
                    aria-pressed={isSelected}
                    aria-label={label}
                    className={
                      PILL_BASE + " " + (isSelected ? SELECTED_ACCENT : UNSELECTED_PILL)
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
