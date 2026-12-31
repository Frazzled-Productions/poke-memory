"use client";

import { cardPanel } from "@/lib/utils/class-names";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { getTypeName } from "@/lib/i18n/typeNames";
import { useLocalePokemonName } from "@/lib/i18n/useLocalePokemonName";
import type { SeedPokemon } from "@/lib/pokemon/seed";

// Modern chart, defensive factors in seed type order. Each ability is
// conditional on the indicated incoming move, not a universal modifier.
const decks = {
  traps: [
    [212, "fire", 2, 2],
    [598, "fire", 2, 2],
    [485, "ground", 2, 2],
    [260, "grass", 2, 2],
    [423, "electric", 2, 0],
    [823, "grass", 0.5, 0.5],
    [1000, "fairy", 0.5, 1],
    [823, "electric", 2, 1],
  ],
  abilities: [
    [479, "ground", 2, 1, "levitate", "immune"],
    [485, "fire", 0.5, 2, "flash", "immune"],
    [135, "electric", 0.5, 1, "volt", "immune"],
    [134, "water", 0.5, 1, "water", "immune"],
    [968, "ground", 2, 1, "earth", "immune"],
    [437, "fire", 2, 1, "heat", "half"],
    [672, "grass", 0.5, 1, "sap", "immune"],
    [25, "electric", 0.5, 1, "rod", "immune"],
    [423, "water", 0.5, 2, "storm", "immune"],
    [454, "water", 1, 1, "dry", "immune"],
    [143, "ice", 1, 1, "fat", "half"],
    [292, "water", 1, 1, "wonder", "guard"],
  ],
  speed: [
    [6, 445],
    [887, 135],
    [461, 6],
  ],
} as const;

type Mode = keyof typeof decks;
const button =
  "rounded-lg border border-current px-3 py-2 enabled:hover:underline aria-pressed:font-bold aria-pressed:ring-2 aria-pressed:ring-current";
const maxSpeed = (base: number) => Math.floor(((base + 52) * 11) / 10);

export default function CompetitiveCards({
  pokemon,
}: {
  pokemon: readonly SeedPokemon[];
}) {
  const t = useTranslations("competitive");
  const [mode, setMode] = useState<Mode>("traps");
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number>();
  const deck = decks[mode];
  const card = deck[index];
  const first = pokemon.find((p) => p.id === card[0]);
  const second =
    card.length === 2 ? pokemon.find((p) => p.id === card[1]) : first;
  if (!first || !second) return null;
  function start(next: Mode, position: number) {
    setMode(next);
    setIndex(position);
    setPicked(undefined);
  }
  return (
    <details className={`mb-5 ${cardPanel}`}>
      <summary className="cursor-pointer font-semibold">{t("title")}</summary>
      <div className="my-4 flex flex-wrap gap-3">
        {(["traps", "abilities", "speed"] as const).map((key) => (
          <button
            key={key}
            className={button}
            aria-pressed={mode === key}
            onClick={() => start(key, 0)}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <Round
        card={card}
        first={first}
        second={second}
        picked={picked}
        choose={setPicked}
      />
      {picked !== undefined && (
        <button
          className={button}
          onClick={() => start(mode, (index + 1) % deck.length)}
        >
          {t("next")} · {index + 1}/{deck.length}
        </button>
      )}
    </details>
  );
}

function Round({
  card,
  first,
  second,
  picked,
  choose,
}: {
  card: (typeof decks)[Mode][number];
  first: SeedPokemon;
  second: SeedPokemon;
  picked: number | undefined;
  choose: (index: number) => void;
}) {
  const t = useTranslations("competitive");
  const types = useTranslations("types");
  const a = useLocalePokemonName(first.speciesId, first.name).name;
  const b = useLocalePokemonName(second.speciesId, second.name).name;
  let question, reveal, correct, options;
  if (card.length === 2) {
    question = t("faster");
    options = [a, b];
    const left = first.stats.speed,
      right = second.stats.speed;
    correct = Number(right > left);
    reveal = t("values", {
      a,
      b,
      left,
      right,
      x: maxSpeed(left),
      y: maxSpeed(right),
    });
  } else {
    const [, attack, x, y, ability, effect] = card;
    const chart = x * y;
    const result = chart * (effect === "half" ? 0.5 : effect ? 0 : 1);
    const move = getTypeName(attack, types);
    const skill = ability && t(ability);
    question = t("damage", {
      move,
      name: a,
      types: first.types.map((type) => getTypeName(type, types)).join(" / "),
      skill: skill || t("chart"),
    });
    const values = [0, 0.25, 0.5, 1, 2, 4];
    options = values.map((n) => n + "×");
    correct = values.indexOf(result);
    reveal = effect
      ? t(effect, {
          skill: skill!,
          move,
          chart: chart + "×",
          result: result + "×",
        })
      : `${x} × ${y} = ${chart}×`;
  }
  return (
    <div aria-live="polite">
      <p>{question}</p>
      <div className="my-4 flex flex-wrap gap-3">
        {options.map((label, i) => (
          <button
            key={label}
            className={button}
            aria-pressed={picked === i}
            disabled={picked !== undefined}
            onClick={() => choose(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {picked !== undefined && (
        <p role="status" className="mb-4">
          <strong>
            {t(picked === correct ? "right" : "wrong")} <span>{options[correct]}</span>
          </strong>{" "}
          · {reveal}
        </p>
      )}
    </div>
  );
}
